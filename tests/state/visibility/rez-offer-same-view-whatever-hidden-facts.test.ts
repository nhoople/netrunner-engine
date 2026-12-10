/**
 * TL-backfill-1, D4. Cards that offer the Corp a rez:
 * - Executive Boot Camp: "When your turn begins, you may rez a card,
 *   lowering the rez cost by 1[credit]."
 * - Surat City Grid: "Whenever you rez another card in the root of or
 *   protecting this server, you may rez 1 card, paying 2[credit] less."
 * - Amazon Industrial Zone: "Whenever you install a piece of ice protecting
 *   this server, you may immediately rez it, lowering its rez cost by 3."
 * - Haas-Bioroid: Architects of Tomorrow: "The first time each turn the
 *   Runner passes a rezzed piece of bioroid ice, you may rez 1 bioroid card,
 *   paying 4[credit] less."
 *
 * Which facedown cards the Corp could rez, and whether it can afford one,
 * is hidden information (CR 10.2.2a, 1.21.1): what the Runner and a
 * spectator see when the offer comes up must not depend on it. Each pair of
 * games differs only in the Corp's credits (open, so left out of the
 * comparison) or in which facedown card is installed (given the same id in
 * both). The Corp declines the offer in both.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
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
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

const X = "facedown-x";

function withoutCorpCredits(view: PublicView): PublicView {
  const copy = structuredClone(view);
  const corpPool = view.viewer === "runner" ? copy.opponent : copy.self;
  (corpPool as { credits?: number }).credits = undefined;
  return copy;
}

const asIs = (v: PublicView) => v;

function expectSameViews(
  a: GameState,
  b: GameState,
  shape: (v: PublicView) => PublicView,
  label: string,
): void {
  for (const viewer of ["runner", "spectator"] as Viewer[]) {
    expect(
      shape(getPublicView(b, viewer)),
      `${viewer}'s view ${label} (${a.timingKey})`,
    ).toEqual(shape(getPublicView(a, viewer)));
  }
}

function both(
  a: GameState,
  b: GameState,
  action: Action,
): [GameState, GameState] {
  const ra = applyAction(a, action);
  const rb = applyAction(b, action);
  expect(ra.ok, `${JSON.stringify(action)} in the first game`).toBe(true);
  expect(rb.ok, `${JSON.stringify(action)} in the second game`).toBe(true);
  if (!ra.ok || !rb.ok) throw new Error(`${action.type} refused`);
  return [ra.state, rb.state];
}

const PASSIVE: Action["type"][] = [
  "basic_gain_credit",
  "discard_to_hand_size",
  "continue_run",
  "pass_window",
];

/**
 * From `a` and `b`, compare the views, take `first` (if given) in both, then
 * play both on with the same passive step (each listed in both games) until
 * a choice opens in either, comparing the views after every step. At the
 * choice, the Corp declines (`declineId`) in both; play on, comparing, for
 * `after` more steps.
 */
function expectSameViewsThroughOffer(
  a: GameState,
  b: GameState,
  opts: {
    first?: Action;
    declineId: string;
    shape?: (v: PublicView) => PublicView;
    after?: number;
  },
): void {
  const shape = opts.shape ?? asIs;
  expectSameViews(a, b, shape, "before");
  if (opts.first) {
    [a, b] = both(a, b, opts.first);
    expectSameViews(a, b, shape, `after ${opts.first.type}`);
  }
  let offered = false;
  let after = opts.after ?? 6;
  for (let i = 0; i < 120 && after > 0; i++) {
    if (a.pendingChoice || b.pendingChoice) {
      // The offer is open: the Runner and a spectator see the same.
      expectSameViews(a, b, shape, "while the offer is open");
      [a, b] = both(a, b, { type: "choose_option", optionId: opts.declineId });
      offered = true;
    } else {
      const legalB = legalActions(b);
      const next = PASSIVE.map((t) =>
        legalActions(a).find(
          (x) =>
            x.type === t &&
            legalB.some((y) => JSON.stringify(y) === JSON.stringify(x)),
        ),
      ).find(Boolean);
      if (!next) throw new Error(`no common passive step at ${a.timingKey}`);
      [a, b] = both(a, b, next);
      if (offered) after--;
    }
    expectSameViews(a, b, shape, "after a step");
  }
  expect(offered, "the offer came up").toBe(true);
}

/**
 * Executive Boot Camp rezzed in one remote and `xDefId` facedown in another
 * (turn 1); at the Runner's action the Corp has `corpCredits` (set directly).
 */
function bootCamp(xDefId: string, corpCredits: number): GameState {
  let s = newGame({ hq: ["executive-boot-camp"] });
  putCard(s, xDefId, "corp:hq", { id: X });
  s = corpInstall(s, "executive-boot-camp-1", "new");
  s = rez(s, "executive-boot-camp-1");
  s = corpInstall(s, X, "new");
  s = toRunnerAction(s);
  s.corp.credits = corpCredits;
  return s;
}

/**
 * Surat City Grid and PAD Campaign in one remote, `xDefId` facedown in
 * another; the Corp has `corpCredits` (set directly) before rezzing Surat
 * (2). The first step rezzes PAD Campaign (2), which meets Surat's trigger.
 */
function surat(xDefId: string, corpCredits: number): GameState {
  let s = newGame({ hq: ["surat-city-grid", "pad-campaign"] });
  putCard(s, xDefId, "corp:hq", { id: X });
  s = corpInstall(s, "surat-city-grid-1", "new");
  const server = serverOf(s, "surat-city-grid-1");
  s = corpInstall(s, "pad-campaign-1", { root: server });
  s.corp.credits = corpCredits;
  s = corpInstall(s, X, "new");
  return rez(s, "surat-city-grid-1");
}
const rezPad: Action = { type: "rez_asset", cardId: "pad-campaign-1" };

/**
 * Amazon Industrial Zone rezzed in a remote (turn 1); at the Corp's next
 * action the Corp has `corpCredits` (set directly), and `iceDefId` is in HQ.
 * The first step installs that ice protecting the remote.
 */
function amazon(
  iceDefId: string,
  corpCredits: number,
): { s: GameState; install: Action } {
  let s = newGame({ hq: ["amazon-industrial-zone"] });
  putCard(s, iceDefId, "corp:hq", { id: X });
  s = corpInstall(s, "amazon-industrial-zone-1", "new");
  const server: ServerId = serverOf(s, "amazon-industrial-zone-1");
  s = rez(s, "amazon-industrial-zone-1");
  s = toCorpAction(s);
  s.corp.credits = corpCredits;
  return {
    s,
    install: {
      type: "basic_install",
      cardId: X,
      destination: { kind: "protect", serverId: server },
    },
  };
}

/**
 * Haas-Bioroid: Architects of Tomorrow. Turn 1: PAD Campaign in a remote,
 * Eli 1.0 (bioroid) protecting it, `xDefId` facedown protecting HQ. On the
 * Runner's turn the Corp has `corpCredits` (set directly), rezzes Eli (3) on
 * approach, and the Runner breaks both its subroutines with clicks, so the
 * next steps pass it.
 */
function architects(xDefId: string, corpCredits: number): GameState {
  let s = newGame({
    hq: ["pad-campaign", "eli-1-0"],
    corpIdentity: "haas-bioroid-architects-of-tomorrow",
  });
  putCard(s, xDefId, "corp:hq", { id: X });
  s = corpInstall(s, "pad-campaign-1", "new");
  const server = serverOf(s, "pad-campaign-1");
  s = corpInstall(s, "eli-1-0-1", { ice: server });
  s = corpInstall(s, X, { ice: "hq" });
  s = toRunnerAction(s);
  s.corp.credits = corpCredits;
  s = startRun(s, server, "encounter_ice", 0, { rez: ["eli-1-0-1"] });
  const take = (action: Action) => {
    const r = applyAction(s, action);
    if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
    s = r.state;
  };
  take({ type: "break_bioroid_subroutine", subIndex: 0 });
  // Pass any window the break opened until the Runner may break again.
  for (let i = 0; i < 4; i++) {
    const again: Action = { type: "break_bioroid_subroutine", subIndex: 1 };
    if (
      legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(again))
    )
      break;
    take({ type: "pass_window" });
  }
  take({ type: "break_bioroid_subroutine", subIndex: 1 });
  return s;
}

describe("A rez offer shows the Runner and a spectator nothing of what the Corp could rez or afford (CR 10.2.2a)", () => {
  it("Executive Boot Camp: the same views when the Corp can or cannot afford to rez PAD Campaign (CR 10.2.2a)", () => {
    expectSameViewsThroughOffer(
      bootCamp("pad-campaign", 10),
      bootCamp("pad-campaign", 0),
      { declineId: "decline-rez-discount", shape: withoutCorpCredits },
    );
  });

  it("Executive Boot Camp: the same views with PAD Campaign or an agenda facedown (CR 10.2.2a, 1.21.1)", () => {
    expectSameViewsThroughOffer(
      bootCamp("pad-campaign", 5),
      bootCamp("hostile-takeover", 5),
      { declineId: "decline-rez-discount" },
    );
  });

  it("Surat City Grid: the same views when the Corp can or cannot afford to rez Adonis Campaign (CR 10.2.2a)", () => {
    // After Surat and PAD (4): 10 credits in one game, 0 in the other.
    expectSameViewsThroughOffer(
      surat("adonis-campaign", 14),
      surat("adonis-campaign", 4),
      { first: rezPad, declineId: "surat:decline", shape: withoutCorpCredits },
    );
  });

  it("Surat City Grid: the same views with Adonis Campaign or an agenda facedown (CR 10.2.2a, 1.21.1)", () => {
    expectSameViewsThroughOffer(
      surat("adonis-campaign", 7),
      surat("hostile-takeover", 7),
      { first: rezPad, declineId: "surat:decline" },
    );
  });

  it("Amazon Industrial Zone: the same views when the Corp can or cannot afford to rez the installed Tollbooth (CR 10.2.2a)", () => {
    const rich = amazon("tollbooth", 10);
    const broke = amazon("tollbooth", 0);
    expectSameViewsThroughOffer(rich.s, broke.s, {
      first: rich.install,
      declineId: "decline",
      shape: withoutCorpCredits,
    });
  });

  it("Amazon Industrial Zone: the same views whether the installed ice is Ice Wall (free after 3 less) or Tollbooth (CR 10.2.2a, 1.21.1)", () => {
    const iceWall = amazon("ice-wall", 0);
    const tollbooth = amazon("tollbooth", 0);
    expectSameViewsThroughOffer(iceWall.s, tollbooth.s, {
      first: iceWall.install,
      declineId: "decline",
    });
  });

  it("Haas-Bioroid: Architects of Tomorrow: the same views when the Corp can or cannot afford to rez Ichi 1.0 (CR 10.2.2a)", () => {
    // After Eli's 3: 10 credits in one game, 0 in the other (Ichi costs 5 − 4).
    expectSameViewsThroughOffer(
      architects("ichi-1-0", 13),
      architects("ichi-1-0", 3),
      { declineId: "decline-rez-discount", shape: withoutCorpCredits },
    );
  });

  it("Haas-Bioroid: Architects of Tomorrow: the same views with bioroid Ichi 1.0 or Ice Wall facedown (CR 10.2.2a, 1.21.1)", () => {
    expectSameViewsThroughOffer(
      architects("ichi-1-0", 6),
      architects("ice-wall", 6),
      { declineId: "decline-rez-discount" },
    );
  });
});
