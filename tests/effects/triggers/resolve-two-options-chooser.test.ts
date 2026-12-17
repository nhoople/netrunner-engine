/**
 * "Resolve 2 of the following": who chooses the two, written from the CR
 * and the printed text alone.
 *
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability
 *   carries out its effects and makes any choices required."
 * - Red Level Clearance (Corp operation, play 1): "Resolve 2 of the
 *   following in any order: Draw 2 cards. Gain 2[credit]. Install 1
 *   non-agenda card from HQ. Gain [click]." The Corp plays it, so the Corp
 *   chooses.
 * - Bahia Bands (Runner event, play 2): "Run any server. If successful,
 *   resolve 2 of the following in any order: Draw 2 cards. Install 1 card
 *   from your grip, paying 1[credit] less. Remove 1 tag. Place 4[credit] on
 *   this event. ..." The Runner plays it, so the Runner chooses.
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  newGame,
  passRun,
  play,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

/** The seats `queryLegality` lets answer the open choice. */
function choosers(s: GameState): string[] {
  return [
    ...new Set(
      queryLegality(s)
        .legal.filter((e) => e.action.type === "choose_option")
        .map((e) => e.actor),
    ),
  ];
}

/** Each offered option, named by the printed choice its label or id names. */
function offered(
  s: GameState,
  seat: "corp" | "runner",
  names: Record<string, RegExp>,
): Array<{ id: string; name: string }> {
  const ids = legalActions(s).flatMap((a) =>
    a.type === "choose_option" ? [a.optionId] : [],
  );
  const labels = new Map(
    (engineIdView(s, seat).pendingChoice?.options ?? []).map((o) => [
      o.id,
      o.label,
    ]),
  );
  return ids.map((id) => {
    const text = `${id} ${labels.get(id) ?? ""}`;
    const name = Object.entries(names).find(([, re]) => re.test(text))?.[0];
    return { id, name: name ?? `unknown: ${text}` };
  });
}

function choose(
  s: GameState,
  options: { id: string; name: string }[],
  name: string,
) {
  const option = options.find((o) => o.name === name);
  expect(option, `an option to ${name}`).toBeDefined();
  return act(s, { type: "choose_option", optionId: option!.id });
}

const RED_LEVEL = {
  draw: /draw/i,
  credits: /gain 2|credit/i,
  install: /install/i,
  click: /click/i,
};

const BAHIA = {
  draw: /draw/i,
  install: /install/i,
  tag: /tag/i,
  place: /place|4¢|bank/i,
};

describe("Red Level Clearance: the Corp chooses 2 of its options (CR 1.14.5)", () => {
  function played() {
    const s = newGame({
      hq: ["red-level-clearance"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
    });
    // The Corp's mandatory draw took hedge-fund-1; hedge-fund-2 and 3 are
    // the top of R&D.
    expect(s.corp.deck.slice(0, 2)).toEqual(["hedge-fund-2", "hedge-fund-3"]);
    return { before: snapshot(s), s: play(s, "red-level-clearance-1") };
  }

  it("the Corp, not the Runner, chooses among the four options (CR 1.14.5)", () => {
    const { s } = played();
    expect(choosers(s)).toEqual(["corp"]);
    expect(anyOrder(offered(s, "corp", RED_LEVEL).map((o) => o.name))).toEqual(
      anyOrder(["draw", "credits", "install", "click"]),
    );
  });

  it("choosing gain 2 credits and then draw 2: the second choice is the Corp's among the other three, and both resolve (CR 1.14.5)", () => {
    const start = played();
    const before = start.before;
    let s = start.s;
    s = choose(s, offered(s, "corp", RED_LEVEL), "credits");
    expect(choosers(s)).toEqual(["corp"]);
    expect(anyOrder(offered(s, "corp", RED_LEVEL).map((o) => o.name))).toEqual(
      anyOrder(["draw", "install", "click"]),
    );
    s = choose(s, offered(s, "corp", RED_LEVEL), "draw");
    expect(s.pendingChoice).toBeNull();
    // Play cost 1, then gain 2; one click spent and none gained.
    expectStateDelta(before, s, { "corp.credits": 1, "corp.clicks": -1 });
    expect(anyOrder(s.corp.hand)).toEqual(
      anyOrder([
        ...before.corp.hand.filter((id) => id !== "red-level-clearance-1"),
        "hedge-fund-2",
        "hedge-fund-3",
      ]),
    );
    expect(s.corp.deck).toEqual(before.corp.deck.slice(2));
    expect(s.corp.discardPile).toContain("red-level-clearance-1");
  });
});

describe("Bahia Bands: the Runner chooses 2 of its options (CR 1.14.5)", () => {
  function atChoice() {
    let s = newGame({
      grip: ["bahia-bands"],
      stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(s);
    // The Runner's tag: how it got there is not what the test is about.
    s.runner.tags = 1;
    const before = snapshot(s);
    s = act(s, {
      type: "play_event",
      cardId: "bahia-bands-1",
      serverId: "archives",
    });
    s = passRun(s);
    return { before, s };
  }

  it("on a successful run, the Runner, not the Corp, chooses among the four options (CR 1.14.5)", () => {
    const { s } = atChoice();
    expect(choosers(s)).toEqual(["runner"]);
    expect(anyOrder(offered(s, "runner", BAHIA).map((o) => o.name))).toEqual(
      anyOrder(["draw", "install", "tag", "place"]),
    );
  });

  it("choosing remove 1 tag and then draw 2: the Runner has no tag and 2 more cards (CR 1.14.5)", () => {
    const start = atChoice();
    const before = start.before;
    let s = start.s;
    s = choose(s, offered(s, "runner", BAHIA), "tag");
    expect(choosers(s)).toEqual(["runner"]);
    expect(anyOrder(offered(s, "runner", BAHIA).map((o) => o.name))).toEqual(
      anyOrder(["draw", "install", "place"]),
    );
    s = choose(s, offered(s, "runner", BAHIA), "draw");
    s = toRunnerAction(s);
    // Play cost 2 and the play action's click.
    expectStateDelta(before, s, {
      "runner.tags": -1,
      "runner.credits": -2,
      "runner.clicks": -1,
    });
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder([
        ...before.runner.hand.filter((id) => id !== "bahia-bands-1"),
        "sure-gamble-1",
        "sure-gamble-2",
      ]),
    );
    expect(s.runner.deck[0]).toBe("sure-gamble-3");
    expect(s.runner.discardPile).toEqual(["bahia-bands-1"]);
  });
});
