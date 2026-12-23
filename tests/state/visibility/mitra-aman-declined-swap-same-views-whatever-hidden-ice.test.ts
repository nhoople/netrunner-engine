/**
 * Mitra Aman's swap question does not tell the Runner or a spectator
 * whether HQ or facedown Archives holds a piece of ice.
 *
 * Mitra Aman (upgrade): "Whenever the Runner approaches a piece of ice
 * protecting this server, you may trash this upgrade. If you do, gain
 * 3[credit] and you may swap the ice being approached with a piece of ice
 * from Archives or HQ."
 *
 * CR 10.2.2a: hidden information "includes facedown cards in play or in
 * Archives, cards in HQ or R&D". CR 10.2.2b: "A player cannot learn hidden
 * information without the aid of a game effect, rule, or another player
 * verbally communicating the information." CR 9.6.9c: the controller "may
 * still decline any optional constituent effects that arise during its
 * resolution", so the Corp may hold ice and not swap. Whether the game
 * stops and waits for the Corp is seen by every seat, so it must not depend
 * on whether a hidden card is ice. CR 5.5.2a: "Cards discarded from HQ are
 * always sent to Archives facedown".
 *
 * CR 8.8.4b: in a swap between zones where one card is installed, "The
 * other card becomes installed in the exact position the first card
 * occupied".
 *
 * Form: games that differ only in the definition of one hidden card, given
 * the same id (`hidden-card`) in each: a piece of ice (Enigma) or an
 * operation (Hedge Fund), in HQ or discarded facedown to Archives. Set up by
 * legal moves; the run is stepped with `applyAction` on actions
 * `legalActions` lists, and the Runner's and the spectator's whole
 * `getPublicView` is recorded at every stop from the run's start to the
 * Runner's next action.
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
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  corpInstall,
  newGame,
  rez,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIDDEN = "hidden-card";
const MITRA = "mitra-aman-1";
/** The ice protecting Mitra Aman's server. */
const ICE_WALL = "ice-wall-1";
/** A piece of ice the Corp could swap in. */
const ICE = "enigma";
/** Not ice: an operation. */
const NOT_ICE = "hedge-fund";
/** Non-ice cards the Corp keeps in HQ when the hidden card is discarded. */
const FILLERS = [
  "beanstalk-royalties",
  "pad-campaign",
  "adonis-campaign",
  "hostile-takeover",
  "restructure",
] as const;

type Where = "hq" | "archives";

/**
 * The Runner's first action, with Mitra Aman installed and rezzed in a new
 * remote, Ice Wall unrezzed protecting it, and `defId` (as `hidden-card`)
 * in HQ, or discarded facedown from HQ to Archives at the end of the
 * Corp's turn (CR 5.5.2a). No other card in HQ or Archives is ice.
 */
function build(
  defId: string,
  where: Where,
): { s: GameState; server: ServerId } {
  const fillers = where === "archives" ? FILLERS : [];
  let s = newGame({ hq: ["mitra-aman", "ice-wall", ...fillers] });
  putCard(s, defId, "corp:hq", { id: HIDDEN });
  // HQ holds exactly these cards; the hidden card is the last added, so
  // the end-of-turn discard (6 cards, maximum hand size 5) takes it.
  setZone(s, "corp:hq", [
    MITRA,
    ICE_WALL,
    ...fillers.map((f) => `${f}-1`),
    HIDDEN,
  ]);
  s = corpInstall(s, MITRA, "new");
  const server = serverOf(s, MITRA);
  s = rez(s, MITRA);
  s = corpInstall(s, ICE_WALL, { ice: server });
  s = toRunnerAction(s);
  const zone = s.cards[HIDDEN]?.zone;
  const want = where === "hq" ? "corp:hq" : "corp:archives";
  if (zone !== want) {
    throw new Error(`setup: ${HIDDEN} is in ${zone}, not ${want}`);
  }
  if (s.corp.discardPile.length !== (where === "hq" ? 0 : 1)) {
    throw new Error(`setup: Archives holds ${s.corp.discardPile.join(", ")}`);
  }
  return { s, server };
}

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** The listed answer to the open choice whose option id is `id`. */
function option(legal: readonly Action[], id: string): Action | undefined {
  return legal.find((a) => a.type === "choose_option" && a.optionId === id);
}

/**
 * Run on `server` and walk the run to the Runner's next action, recording
 * each viewer's view at every stop (the first before the run starts). The
 * Corp trashes Mitra Aman when asked ("activate"); asked about the swap,
 * it declines, or with `swap` picks the hidden card. The Runner passes,
 * never jacks out, and breaches and accesses as offered.
 */
function walk(
  start: { s: GameState; server: ServerId },
  viewers: readonly Viewer[],
  swap = false,
): { views: Map<Viewer, PublicView[]>; end: GameState } {
  const views = new Map<Viewer, PublicView[]>(viewers.map((v) => [v, []]));
  const record = (s: GameState) => {
    for (const v of viewers) views.get(v)!.push(getPublicView(s, v));
  };
  record(start.s);
  let s = hostStep(start.s, { type: "basic_run", serverId: start.server });
  record(s);
  for (let i = 0; i < 80; i++) {
    if (!s.run && s.timingKey === "runner.takeAction" && !s.pendingChoice) {
      return { views, end: s };
    }
    const legal = legalActions(s);
    const next =
      option(legal, "activate") ??
      (swap
        ? legal.find(
            (a) => a.type === "choose_option" && a.optionId.includes(HIDDEN),
          )
        : undefined) ??
      option(legal, "decline") ??
      legal.find((a) => a.type === "continue_run") ??
      option(legal, "breach") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => JSON.stringify(a)).join(", ")})`,
      );
    }
    s = hostStep(s, next);
    record(s);
  }
  throw new Error(`the run did not end (at ${s.timingKey})`);
}

/** At each stop: the step, and who the game waits on for a decision. */
const stops = (views: readonly PublicView[]) =>
  views.map(
    (v) => `${v.timingKey} waits on ${v.pendingChoice?.chooser ?? "-"}`,
  );

describe("Mitra Aman: whether the Corp is asked to swap does not tell the Runner or a spectator whether HQ or Archives holds ice (CR 10.2.2a, 10.2.2b, 9.6.9c)", () => {
  for (const where of ["hq", "archives"] as const) {
    it(`control (${where}): the Corp trashes Mitra Aman, gains 3 credits and swaps the approached Ice Wall with the ice from ${where === "hq" ? "HQ" : "facedown Archives"} (CR 8.8.4b)`, () => {
      const start = build(ICE, where);
      const before = snapshot(start.s);
      const { end } = walk(start, ["runner"], true);
      expectStateDelta(before, end, {
        "corp.credits": 3,
        [`cards.${MITRA}.zone`]: { to: "corp:archives" },
        [`cards.${HIDDEN}.zone`]: { to: `server:${start.server}:ice` },
        [`cards.${ICE_WALL}.zone`]: {
          from: `server:${start.server}:ice`,
          to: where === "hq" ? "corp:hq" : "corp:archives",
        },
      });
    });

    it(`control (${where}): when the Corp declines the swap it still gains 3 credits, Mitra Aman is trashed and Ice Wall stays where it is`, () => {
      const start = build(ICE, where);
      const before = snapshot(start.s);
      const { end } = walk(start, ["runner"]);
      expectStateDelta(before, end, {
        "corp.credits": 3,
        [`cards.${MITRA}.zone`]: { to: "corp:archives" },
      });
      expect(end.cards[ICE_WALL]?.zone).toBe(`server:${start.server}:ice`);
      expect(end.cards[HIDDEN]?.zone).toBe(before.cards[HIDDEN]?.zone);
    });

    it(`${where === "hq" ? "HQ" : "facedown Archives"}: the Runner and a spectator see the same stops and the same views, start to end, whether the hidden card is ice or not, when the Corp trashes Mitra Aman and declines the swap`, () => {
      const viewers = ["runner", "spectator"] as const;
      const ice = walk(build(ICE, where), viewers);
      const notIce = walk(build(NOT_ICE, where), viewers);
      for (const viewer of viewers) {
        const a = ice.views.get(viewer)!;
        const b = notIce.views.get(viewer)!;
        expect(stops(a), `${viewer}: the stops`).toEqual(stops(b));
        expect(a, `${viewer}: the views`).toEqual(b);
      }
    });
  }
});
