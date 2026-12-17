/**
 * Focus Group: the Corp chooses a card type, the grip is revealed, and the
 * Corp chooses X up to the number of revealed cards of that type (written
 * from the rules and the printed text alone).
 *
 * Focus Group: "Play only if the Runner made a successful run during their
 * last turn. Choose a card type, then reveal the grip. Choose a value for X
 * equal to or less than the number of revealed cards of the chosen type.
 * You may pay X[credit] to place X advancement counters on 1 installed
 * card."
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 10.2.2a: the grip is hidden
 * information until revealed.
 *
 * The grip is exactly Corroder and Gordian Blade (programs) and Sure Gamble
 * (an event), so X may be 0, 1 or 2 when the Corp chooses program.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";

const GRIP = ["corroder-1", "gordian-blade-1", "sure-gamble-1"];

describe("Focus Group reveals the grip and offers X up to the number of revealed cards of the chosen type (Focus Group, CR 1.21.3, 10.2.2a)", () => {
  it("after a successful run on Archives, the Corp is asked for exactly event, hardware, program or resource; choosing program reveals the grip to both seats and offers X = 0, 1 or 2", () => {
    let s = newGame({
      hq: ["focus-group", "ice-wall"],
      grip: ["corroder", "gordian-blade", "sure-gamble"],
    });
    // The grip is exactly the three cards the case needs.
    setZone(s, "runner:grip", GRIP);
    // An installed card for the advancement counters.
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });

    // The Runner's turn 1: a successful run on Archives (it holds no card).
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toCorpAction(endTurn(s));
    expect(s.corp.discardPile).toEqual([]);
    expect(s.runner.hand).toEqual(GRIP);

    s = play(s, "focus-group-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(
      anyOrder(s.pendingChoice?.options.map((o) => o.label) ?? []),
    ).toEqual(
      anyOrder([
        "Choose event",
        "Choose hardware",
        "Choose program",
        "Choose resource",
      ]),
    );
    // No card is revealed before the type is chosen.
    expect(
      getPublicView(s, "runner").reveals.filter(
        (r) => r.sourceTitle === "Focus Group",
      ),
    ).toEqual([]);

    const program = s.pendingChoice?.options.find(
      (o) => o.label === "Choose program",
    );
    s = act(s, { type: "choose_option", optionId: program!.id });

    for (const seat of ["corp", "runner"] as const) {
      const reveals = getPublicView(s, seat).reveals.filter(
        (r) => r.sourceTitle === "Focus Group",
      );
      expect(reveals).toHaveLength(1);
      expect(anyOrder(reveals[0]?.cards.map((c) => c.title) ?? [])).toEqual(
        anyOrder(["Corroder", "Gordian Blade", "Sure Gamble"]),
      );
    }

    // X is 0, 1 or 2: two revealed programs.
    expect(s.pendingChoice?.chooser).toBe("corp");
    const values = (s.pendingChoice?.options ?? []).map((o) =>
      Number(/(\d+)/.exec(o.label)?.[1]),
    );
    expect([...values].sort()).toEqual([0, 1, 2]);
    expect(s.runner.hand).toEqual(GRIP);
  });
});
