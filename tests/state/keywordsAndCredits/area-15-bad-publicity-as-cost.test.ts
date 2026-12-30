/**
 * Bad publicity taken as a cost, with Broadcast Square rezzed. Written from the
 * rules, the printed cards and the reading below alone.
 *
 * Valentão and Piranhas: "As an additional cost to rez this ice, take 1 bad
 * publicity or remove 1 tag."
 * Broadcast Square: "Whenever you would take bad publicity, trace[3]. If
 * successful, prevent all of that bad publicity."
 * Leverage: "The Corp may take 2 bad publicity. If they do not, whenever you
 * would take damage until your next turn begins, prevent all of that damage."
 * CR 1.16.11b makes that bad publicity a cost too.
 *
 * CR 1.16.1b makes a cost unpayable when a mandatory interrupt would prevent
 * it. Broadcast Square prevents only if its trace succeeds, which the rules do
 * not settle. The reading here: the cost can be paid, no trace runs, and the
 * Corp takes the bad publicity.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import { snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  passRun,
  rez,
  toRunnerAction,
  runnerInstall,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";

describe("Bad publicity taken as a cost does not meet Broadcast Square (CR 1.16.1b, 1.16.10, 1.16.11b)", () => {
  const SQUARE = "broadcast-square-1";

  /** The Corp installs `ice`, if any, on HQ and Broadcast Square in a remote. */
  function withSquare(
    ice: string | null,
    grip: string[],
    square: boolean,
    corpIdentity?: string,
  ) {
    let s = newGame({
      hq: ["broadcast-square", "hedge-fund", ...(ice ? [ice] : [])],
      grip,
      ...(corpIdentity ? { corpIdentity } : {}),
    });
    s.corp.credits = 12;
    if (ice) s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = corpInstall(s, SQUARE, "new");
    if (square) s = rez(s, SQUARE);
    return toRunnerAction(endTurn(s));
  }

  for (const [ice, title] of [
    ["valentao", "Valentão"],
    ["piranhas", "Piranhas"],
  ] as const) {
    for (const square of [true, false]) {
      it(`the Runner has no tags and Broadcast Square is ${square ? "rezzed" : "not rezzed (control)"}: the Corp takes 1 bad publicity, no trace runs, ${title} is rezzed`, () => {
        const cardId = `${ice}-1`;
        let s = withSquare(ice, [], square);
        expect(s.runner.tags).toBe(0);
        s = act(s, { type: "basic_run", serverId: "hq" });
        s = walk(s, (x) =>
          legalActions(x).some(
            (a) => a.type === "rez_ice" && a.cardId === cardId,
          ),
        );
        const before = snapshot(s);
        s = act(s, { type: "rez_ice", cardId });
        // With no tag to remove there is one way to pay, so nothing is asked.
        expect(s.pendingChoice).toBeNull();
        expect(s.trace).toBeNull();
        expect(s.cards[cardId]!.rezzed).toBe(true);
        expect(s.corp.badPublicity).toBe((before.corp.badPublicity ?? 0) + 1);
        expect(s.corp.credits).toBe(before.corp.credits - 5);
      });
    }
  }

  it("the Runner has 1 tag and the Corp picks the bad publicity over the tag: no trace runs, Valentão is rezzed, the tag stays", () => {
    let s = withSquare("valentao", [], true);
    // How the Runner came by the tag is not what the test is about.
    s.runner.tags = 1;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "rez_ice" && a.cardId === "valentao-1",
      ),
    );
    const before = snapshot(s);
    s = act(s, { type: "rez_ice", cardId: "valentao-1" });
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = act(s, optionFor(s, "Take 1 bad publicity"));
    expect(s.trace).toBeNull();
    expect(s.cards["valentao-1"]!.rezzed).toBe(true);
    expect(s.corp.badPublicity).toBe((before.corp.badPublicity ?? 0) + 1);
    expect(s.runner.tags).toBe(1);
  });

  it("the Corp takes 2 bad publicity for Leverage: no trace runs, and the Runner's damage is not prevented", () => {
    let s = withSquare(null, ["leverage"], true);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = toRunnerAction(passRun(s));
    s = act(s, { type: "play_event", cardId: "leverage-1" });
    const before = snapshot(s);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual([
      "Take 2 bad publicity",
      "Decline — Runner prevents all damage until their next turn",
    ]);
    s = act(s, optionFor(s, "Take 2 bad publicity"));
    expect(s.trace).toBeNull();
    expect(s.corp.badPublicity).toBe((before.corp.badPublicity ?? 0) + 2);
    expect(s.turn.leveragePreventRunnerDamage ?? false).toBe(false);
  });

  it("The Outfit still gains 3 credits for the bad publicity taken to rez Valentão (CR 9.6.5a)", () => {
    let s = withSquare(
      "valentao",
      [],
      true,
      "the-outfit-family-owned-and-operated",
    );
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "rez_ice" && a.cardId === "valentao-1",
      ),
    );
    const before = snapshot(s);
    s = act(s, { type: "rez_ice", cardId: "valentao-1" });
    expect(s.cards["valentao-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(before.corp.credits - 5 + 3);
  });

  it("Raymond Flint still breaches HQ for the bad publicity taken for Leverage (CR 9.6.5a, 10.3.4)", () => {
    let s = withSquare(null, ["leverage", "raymond-flint"], true);
    s = toRunnerAction(runnerInstall(s, "raymond-flint-1"));
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = toRunnerAction(passRun(s));
    s = act(s, { type: "play_event", cardId: "leverage-1" });
    s = act(s, optionFor(s, "Take 2 bad publicity"));
    expect(s.trace).toBeNull();
    // HQ is breached: the Runner is offered an access there.
    expect(legalActions(s).map((a) => a.type)).toEqual(["access_card"]);
  });
});
