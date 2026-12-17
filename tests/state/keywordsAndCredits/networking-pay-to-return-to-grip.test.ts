/**
 * Networking: the Runner may pay 1 credit to add it to the grip, and only
 * when it can pay (written from the rules and the printed text alone).
 *
 * Networking: "Remove 1 tag. Then, you may pay 1[credit] to add this event
 * to your grip."
 *
 * CR 1.2.4: with no tag, "Remove 1 tag" does as much as it can and the
 * event goes on. CR 1.14.5: the Runner, who played it, makes its choices.
 * CR 1.16.1: "If a player cannot pay the full cost ... they cannot use the
 * effect associated with that cost", so with 0 credits the Runner cannot
 * choose to pay and Networking is trashed as a played event is.
 */
import { describe, expect, it } from "vitest";
import {
  act,
  newGame,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * The Runner (5 credits, no tags) installs the two programs on its turn 1,
 * leaving 5 - cost - cost credits, then plays Networking (cost 0).
 */
function playNetworking(programs: [string, string]) {
  let s = newGame({ grip: [...programs, "networking"] });
  s = toRunnerAction(s);
  expect(s.runner.credits).toBe(5);
  expect(s.runner.tags).toBe(0);
  const ids =
    programs[0] === programs[1]
      ? [`${programs[0]}-1`, `${programs[0]}-2`]
      : [`${programs[0]}-1`, `${programs[1]}-1`];
  for (const id of ids) s = runnerInstall(s, id);
  return play(s, "networking-1");
}

describe("Networking with 1 credit: the Runner may pay to add it to the grip (Networking, CR 1.2.4, 1.14.5, 1.16.1)", () => {
  it("after two Corroders (5 - 2 - 2 = 1 credit), the Runner is offered pay 1 credit or leave in heap; paying leaves 0 credits and Networking in the grip", () => {
    let s = playNetworking(["corroder", "corroder"]);

    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe("networking-1");
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["return", "decline"]),
    );
    expect(s.runner.credits).toBe(1);

    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: "return" });

    expectStateDelta(before, s, {
      "runner.credits": { from: 1, to: 0 },
      "cards.networking-1.zone": { to: "runner:grip" },
    });
    expect(s.runner.hand).toContain("networking-1");
    expect(s.runner.discardPile).not.toContain("networking-1");
  });

  it("control: with 0 credits (Corroder and Mimic, 5 - 2 - 3), only leave in heap is offered and Networking ends in the heap", () => {
    let s = playNetworking(["corroder", "mimic"]);
    expect(s.runner.credits).toBe(0);

    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual(["decline"]);

    s = act(s, { type: "choose_option", optionId: "decline" });

    expect(s.runner.credits).toBe(0);
    expect(s.cards["networking-1"]!.zone).toBe("runner:heap");
    expect(s.runner.discardPile).toContain("networking-1");
    expect(s.runner.hand).not.toContain("networking-1");
  });
});
