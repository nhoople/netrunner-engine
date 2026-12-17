/**
 * On a steal, Mystic Maemi and an active Freedom Through Equality are both
 * pending for the Runner, who orders them.
 *
 * Mystic Maemi: "When your turn begins and whenever you steal an agenda,
 * place 1[credit] on this resource." (install cost 1)
 * "Freedom Through Equality": "This card is not trashed until another
 * current is played or an agenda is scored. When you steal an agenda, add
 * "Freedom Through Equality" to your score area as an agenda worth 1 agenda
 * point." (event, current, play cost 3)
 * Hostile Takeover: 1 agenda point.
 *
 * - CR 9.2.8b: "Reaction windows give both players priority, starting with
 *   the active player." It is the Runner's turn.
 * - CR 9.2.8d: "The player with priority during a reaction window may
 *   trigger their pending abilities in any order". Both are the Runner's,
 *   and the default Corp identity (Precision Design) has no steal ability.
 *
 * After both: Mystic Maemi has 1 hosted credit, Freedom Through Equality is
 * in the Runner's score area, and the Runner has 1 + 1 = 2 agenda points.
 *
 * Reached by legal play: the Corp installs Hostile Takeover in a new remote
 * with no ice; on the Runner's turn the Runner installs Mystic Maemi, plays
 * Freedom Through Equality and runs the remote.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";

const MAEMI = "mystic-maemi-1";
const FTE = "freedom-through-equality-1";
const TAKEOVER = "hostile-takeover-1";

const hosted = (s: GameState) => s.cards[MAEMI]?.hostedCredits ?? 0;

/** The Runner's turn up to the steal of Hostile Takeover, with or without Mystic Maemi installed. */
function stealWith(maemi: boolean): GameState {
  let s = newGame({
    hq: ["hostile-takeover"],
    grip: maemi
      ? ["mystic-maemi", "freedom-through-equality"]
      : ["freedom-through-equality"],
  });
  s = corpInstall(s, TAKEOVER, "new");
  const server = serverOf(s, TAKEOVER);
  s = endTurn(s);
  if (maemi) {
    s = runnerInstall(s, MAEMI);
    expect(hosted(s)).toBe(0);
  }
  s = play(s, FTE);
  expect(s.cards[FTE]?.zone).toBe("runner:play-area");
  s = act(s, { type: "basic_run", serverId: server });
  s = passRun(s);
  expect(s.cards[TAKEOVER]?.zone).toBe("runner:score");
  return s;
}

function expectBothResolved(s: GameState) {
  expect(s.pendingChoice).toBeNull();
  expect(s.cards[FTE]?.zone).toBe("runner:score");
  expect(anyOrder(s.runner.scoreArea)).toEqual(anyOrder([TAKEOVER, FTE]));
  expect(engineIdView(s, "runner").self.scorePoints).toBe(2);
  expect(engineIdView(s, "corp").opponent.scorePoints).toBe(2);
}

describe("On a steal, Mystic Maemi and Freedom Through Equality are both the Runner's to order (CR 9.2.8b, 9.2.8d)", () => {
  it.skip("the Runner picks which of the two resolves first; after both, Mystic Maemi has 1 hosted credit and Freedom Through Equality is in the Runner's score area for 2 points (CR 9.2.8d, 8.1.4f; filed, area 11)", () => {
    let s = stealWith(true);

    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(engineIdView(s, "corp").pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(s.pendingChoice!.options.map((o) => o.label))).toEqual(
      anyOrder([s.cards[MAEMI]!.title, s.cards[FTE]!.title]),
    );
    const first = s.pendingChoice!.options.find(
      (o) => o.label === s.cards[FTE]!.title,
    )!;
    s = act(s, { type: "choose_option", optionId: first.id });

    expectBothResolved(s);
    expect(hosted(s)).toBe(1);
    // Play goes on to the Runner's last click.
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(1);
  });

  it.skip("control: no Mystic Maemi: no order to choose; Freedom Through Equality still moves and the Runner has 2 points (CR 9.2.8d, 8.1.4f; filed, area 11)", () => {
    const s = stealWith(false);

    expectBothResolved(s);
  });
});
