/**
 * London Library's install ability does not tell the Corp or a spectator
 * whether the grip holds a non-virus program.
 *
 * - London Library (resource): "[click]: Install a non-virus program from
 *   your grip on London Library, ignoring the install cost."
 * - Corroder is a program (not a virus); Imp is a virus program; Sure
 *   Gamble is an event.
 * - CR 10.2.2a: hidden information includes "cards in the Runner's grip".
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." While the grip is not empty and not revealed, whether a
 *   Runner choice is open, and what the Corp and a spectator are shown of
 *   it, must not depend on what the grip holds. The Runner may decline.
 * - CR 10.2.3a: "the number of cards in ... the grip" is open information,
 *   so the positions compared have grips of the same size.
 *
 * Form: games that differ only in the definitions of the two grip cards,
 * given the same ids (`grip-1`, `grip-2`) in each: (a) Corroder, Sure
 * Gamble; (b) Imp, Sure Gamble; (c) Sure Gamble, Sure Gamble. London
 * Library is installed on the Runner's first turn by a legal install, and
 * the Runner uses its install ability.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { act, endTurn, newGame, runnerInstall } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const LIBRARY = "london-library-1";
const GRIP = ["grip-1", "grip-2"] as const;

type Position = "a" | "b" | "c";

const GRIPS: Record<Position, readonly [string, string]> = {
  a: ["corroder", "sure-gamble"],
  b: ["imp", "sure-gamble"],
  c: ["sure-gamble", "sure-gamble"],
};

/** The Runner's action with London Library installed, the grip exactly the two cards of `position`. */
function build(position: Position): GameState {
  let s = newGame({ grip: ["london-library"] });
  GRIPS[position].forEach((defId, i) => {
    putCard(s, defId, "runner:grip", { id: GRIP[i] });
  });
  setZone(s, "runner:grip", [LIBRARY, ...GRIP]);
  s = endTurn(s);
  return runnerInstall(s, LIBRARY);
}

function useLibrary(s: GameState): GameState {
  return act(s, {
    type: "use_paid_ability",
    cardId: LIBRARY,
    abilityId: "london-library-host",
  });
}

/** What a seat is shown of the open choice, its options in no particular order. */
function choiceSeen(view: PublicView) {
  const choice = view.pendingChoice;
  return {
    timingKey: view.timingKey,
    pendingChoice: choice
      ? {
          ...choice,
          options: [...choice.options]
            .map((o) => JSON.stringify(o))
            .sort()
            .map((o) => JSON.parse(o) as unknown),
        }
      : null,
    pendingExclusiveChoices: view.pendingExclusiveChoices,
  };
}

const OTHER_SEATS: readonly Viewer[] = ["corp", "spectator"];

describe("London Library: the Corp and a spectator cannot tell whether the grip holds a non-virus program (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: the positions look alike to the Corp: same grip size, clicks and credits (CR 10.2.3a)", () => {
    const opp = (p: Position) => {
      const o = getPublicView(build(p), "corp").opponent;
      return [o.handCount, o.clicks, o.credits];
    };
    expect(opp("b")).toEqual(opp("a"));
    expect(opp("c")).toEqual(opp("a"));
  });

  it("control: in (a) the Runner is asked, offered Corroder and a way to decline, and installing it on London Library spends a click and no credits (London Library)", () => {
    const start = build("a");
    const before = snapshot(start);
    let s = useLibrary(start);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    expect(labels.filter((l) => l.includes("Corroder"))).toHaveLength(1);
    expect(labels.filter((l) => l.includes("Sure Gamble"))).toHaveLength(0);
    const option = s.pendingChoice!.options.find((o) =>
      o.label.includes("Corroder"),
    )!;
    expect(
      legalActions(s).some(
        (a) => a.type === "choose_option" && a.optionId === option.id,
      ),
    ).toBe(true);
    s = act(s, { type: "choose_option", optionId: option.id });
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      // Installed (CR 8.5), on London Library as its host (CR 1.13).
      "cards.grip-1.zone": { from: "runner:grip", to: "runner:installed" },
      "cards.grip-1.hostId": { to: LIBRARY },
    });
    // Ignoring the install cost: no credits spent.
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("after the Runner uses London Library, the Corp and a spectator are shown the same thing (a Runner choice open, the same options) whether the grip holds a non-virus program (a), only a virus program (b) or no program (c) (CR 10.2.2a, 10.2.2b)", () => {
    const after = {
      a: useLibrary(build("a")),
      b: useLibrary(build("b")),
      c: useLibrary(build("c")),
    };
    for (const viewer of OTHER_SEATS) {
      const seen = (p: Position) => choiceSeen(getPublicView(after[p], viewer));
      for (const p of ["b", "c"] as const) {
        expect(
          getPublicView(after[p], viewer).pendingChoice?.chooser,
          `${viewer} (${p})`,
        ).toBe("runner");
        expect(seen(p), `${viewer}: (${p}) vs (a) Corroder`).toEqual(seen("a"));
      }
    }
  });
});
