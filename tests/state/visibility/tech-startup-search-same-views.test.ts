/**
 * Tech Startup's search of R&D does not tell the Runner or a spectator
 * whether R&D holds an asset, and the Corp may find nothing.
 *
 * - Tech Startup (asset): "When your turn begins, you may trash Tech
 *   Startup. If you do, search R&D for an asset, reveal it, and install it.
 *   Shuffle R&D."
 * - PAD Campaign is an asset; Hedge Fund is an operation.
 * - CR 8.7.2e: "If a player is searching a deck for one or more cards with
 *   specified criteria, they may choose to fail to find anything, even if
 *   one or more cards matching the criteria exist in that deck."
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D". CR
 *   10.2.2b: "A player cannot learn hidden information without the aid of
 *   a game effect, rule, or another player verbally communicating the
 *   information."
 * - CR 10.2.3a: the number of cards in R&D is open information, so R&D is
 *   five cards in (a) and (b).
 *
 * Form: games set up by legal moves (tests/helpers/game.ts). On turn 1 the
 * Corp installs Tech Startup in a new remote and rezzes it; R&D is made
 * exactly five cards with the same ids (`rd-1` to `rd-5`): (a) `rd-3` is
 * PAD Campaign and the rest Hedge Fund, (b) all Hedge Fund. Both players
 * take credits for the rest of turn 1; when the Corp's turn 2 begins the
 * Corp trashes Tech Startup and searches.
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
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const STARTUP = "tech-startup-1";
const RD = ["rd-1", "rd-2", "rd-3", "rd-4", "rd-5"];
const PAD = "rd-3";

type Position = "a" | "b";

/** The Corp's turn 2 begins with Tech Startup rezzed; its question is open. */
function build(position: Position): GameState {
  let s = newGame({ hq: ["tech-startup"] });
  for (const id of RD) {
    const asset = position === "a" && id === PAD;
    putCard(s, asset ? "pad-campaign" : "hedge-fund", "corp:rd", { id });
  }
  setZone(s, "corp:rd", RD);
  s = corpInstall(s, STARTUP, "new");
  s = rez(s, STARTUP);
  s = endTurn(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, atCorpAction);
}

/** Trash Tech Startup and start the search. */
function toSearch(s: GameState): GameState {
  return act(s, { type: "choose_option", optionId: "accept" });
}

/**
 * Answer the search: pick `pick` if it is offered, else the option that
 * finds no card. Then play on to the Corp's first action.
 */
function finish(s: GameState, pick: string | null): GameState {
  for (let i = 0; i < 4 && s.pendingChoice?.sourceId === STARTUP; i++) {
    const options = engineIdView(s, "corp").pendingChoice?.options ?? [];
    const option =
      (pick ? options.find((o) => o.id.includes(pick)) : undefined) ??
      options.find((o) => !/rd-\d/.test(o.id));
    if (!option) {
      throw new Error(
        `no option to answer: ${options.map((o) => o.id).join(", ")}`,
      );
    }
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  return toCorpAction(s);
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

describe("Tech Startup: the Runner and a spectator cannot tell whether R&D holds an asset (CR 10.2.2a, 10.2.2b, 10.2.3a, 8.7.2e)", () => {
  it("control: when the Corp's turn begins, the Runner sees the same R&D size and the same question in (a) and (b) (CR 10.2.3a)", () => {
    const a = build("a");
    const b = build("b");
    expect(a.pendingChoice?.sourceId).toBe(STARTUP);
    expect(getPublicView(a, "runner").opponent.deckCount).toBe(5);
    expect(seen(getPublicView(b, "runner"))).toEqual(
      seen(getPublicView(a, "runner")),
    );
  });

  it("while the Corp searches R&D, the Runner and a spectator see the same thing whether it holds PAD Campaign (a) or no asset (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = toSearch(build("a"));
    const b = toSearch(build("b"));
    for (const viewer of OTHER_SEATS) {
      expect(
        seen(getPublicView(b, viewer)),
        `${viewer}: (b) no asset in R&D vs (a) PAD Campaign`,
      ).toEqual(seen(getPublicView(a, viewer)));
    }
  });

  it("in (a), the Corp picks PAD Campaign: it is revealed to the Runner and installed, and Tech Startup is trashed (Tech Startup)", () => {
    const start = build("a");
    const before = snapshot(start);
    const s = finish(toSearch(start), PAD);
    expect(s.cards[PAD]?.zone).toMatch(/^server:remote-\d+:root$/);
    expectStateDelta(before, s, {
      [`cards.${STARTUP}.zone`]: { to: "corp:archives" },
    });
    const shown = getPublicView(s, "runner").reveals.flatMap((r) =>
      r.cards.map((c) => c.title),
    );
    expect(shown).toContain("PAD Campaign");
  });

  it("in (b), the Corp finds nothing: no card leaves R&D except the turn's draw, and Tech Startup is trashed (Tech Startup; CR 8.7.2e)", () => {
    const start = build("b");
    const s = finish(toSearch(start), null);
    expect(s.cards[STARTUP]?.zone).toBe("corp:archives");
    expect(RD.filter((id) => s.cards[id]?.zone === "corp:rd")).toHaveLength(4);
    expect(RD.filter((id) => s.cards[id]?.zone === "corp:hq")).toHaveLength(1);
  });

  it("in (a), the Corp may choose to find nothing: PAD Campaign stays in R&D or is drawn, never installed (CR 8.7.2e)", () => {
    const start = build("a");
    const s = toSearch(start);
    const options = engineIdView(s, "corp").pendingChoice?.options ?? [];
    expect(options.some((o) => !/rd-\d/.test(o.id))).toBe(true);
    const after = finish(s, null);
    expect(["corp:rd", "corp:hq"]).toContain(after.cards[PAD]?.zone);
    expect(getPublicView(after, "runner").reveals).toEqual([]);
  });
});
