/**
 * A search of the stack for cards with a subtype asks the Runner whatever
 * the stack holds, lets them find nothing, and shows the Corp and a
 * spectator the same game whether the stack holds no match, one or several.
 *
 * Meeting of Minds (event): "Choose connection or virtual. You may search
 * your stack for 1 resource with the chosen subtype and reveal it. Add that
 * card to your grip. Reveal any number of cards with the chosen subtype in
 * your grip. Gain 1[credit] for each card revealed this way."
 * Djinn (program): "[click], 1[credit]: Search your stack for a virus
 * program, reveal it, and add it to your grip. Shuffle your stack."
 *
 * CR 8.7.2e: "If a player is searching a deck for one or more cards with
 * specified criteria, they may choose to fail to find anything, even if one
 * or more cards matching the criteria exist in that deck." So the search
 * is the Runner's to make, and may find nothing, whatever the stack holds.
 * CR 10.2.2a: hidden information includes "cards in the Runner's grip or
 * stack". CR 10.2.2b: "A player cannot learn hidden information without
 * the aid of a game effect, rule, or another player verbally communicating
 * the information." So while the search is open, the Corp and a spectator
 * see the same open choice, with the same options, however many cards in
 * the stack match.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts). The games of
 * a comparison differ only in the definitions of the three cards on top of
 * the stack, given the same ids (`stack-card-1` to `-3`) in each.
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
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  newGame,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const STACK_IDS = ["stack-card-1", "stack-card-2", "stack-card-3"] as const;
const OTHERS: readonly Viewer[] = ["corp", "spectator"];

/** Three stack cards: how many of them match the search. */
type Setup = { name: string; defs: readonly [string, string, string] };

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

/**
 * Pass windows and take the first option of each later choice until the
 * Runner's next action, so the play or ability has finished.
 */
function settle(s: GameState): GameState {
  for (let i = 0; i < 40; i++) {
    if (s.pendingChoice) {
      s = step(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
      continue;
    }
    if (s.timingKey === "runner.takeAction") return s;
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) throw new Error(`no pass at ${s.timingKey}`);
    s = step(s, pass);
  }
  throw new Error(`the Runner's action was not reached (at ${s.timingKey})`);
}

/**
 * Whether some option of the Runner's open search leaves every matching
 * card out of the grip and the stack as large as it was (CR 8.7.2e).
 */
function someOptionFindsNothing(
  open: GameState,
  matching: readonly string[],
): boolean {
  const choice = open.pendingChoice;
  if (!choice || choice.chooser !== "runner") return false;
  const deckBefore = engineIdView(open, "runner").self.deckCount;
  return choice.options.some((o) => {
    const after = settle(step(open, { type: "choose_option", optionId: o.id }));
    const view = engineIdView(after, "runner");
    return (
      matching.every((id) => !view.self.hand.includes(id)) &&
      view.self.deckCount === deckBefore
    );
  });
}

describe("Meeting of Minds: the search of the stack is the Runner's whatever the stack holds (CR 8.7.2e, 10.2.2a, 10.2.2b)", () => {
  const SETUPS: readonly Setup[] = [
    {
      name: "no connection resource",
      defs: ["daily-casts", "daily-casts", "daily-casts"],
    },
    {
      name: "one connection resource",
      defs: ["kati-jones", "daily-casts", "daily-casts"],
    },
    {
      name: "three connection resources",
      defs: ["kati-jones", "kati-jones", "kati-jones"],
    },
  ];

  /** The Runner's action with Meeting of Minds in the grip and `defs` on top of the stack. */
  function build(defs: readonly string[]): GameState {
    let s = newGame({ grip: ["meeting-of-minds"] });
    defs.forEach((defId, i) =>
      putCard(s, defId, "runner:stack", { id: STACK_IDS[i], index: i }),
    );
    s = toRunnerAction(s);
    // Credits for the play cost (4); how the Runner came by them is not
    // what the test is about.
    s.runner.credits = 10;
    return s;
  }

  /** Play Meeting of Minds and choose connection: the search is next. */
  function searchOpen(defs: readonly string[]): GameState {
    const s = play(build(defs), "meeting-of-minds-1");
    const connection = s.pendingChoice?.options.find((o) =>
      /connection/i.test(o.label),
    );
    if (!connection) throw new Error("no choice of connection was offered");
    return step(s, { type: "choose_option", optionId: connection.id });
  }

  const matchingIn = (defs: readonly string[]) =>
    STACK_IDS.filter((_, i) => defs[i] === "kati-jones");

  for (const setup of SETUPS) {
    it(`the Runner is asked whether to search and what to find when the stack holds ${setup.name} (CR 8.7.2e)${setup.name === "no connection resource" ? "" : " [control]"}`, () => {
      const s = searchOpen(setup.defs);
      expect(
        s.pendingChoice?.chooser,
        "a choice is open for the Runner after connection is chosen",
      ).toBe("runner");
    });
  }

  for (const setup of SETUPS.filter((x) => matchingIn(x.defs).length > 0)) {
    it(`the Runner may find nothing when the stack holds ${setup.name} (CR 8.7.2e)`, () => {
      const s = searchOpen(setup.defs);
      expect(
        someOptionFindsNothing(s, matchingIn(setup.defs)),
        "some answer to the search leaves every connection resource in the stack",
      ).toBe(true);
    });
  }

  it("the Corp's and a spectator's view while the search is open are the same whether the stack holds zero, one or three connection resources (CR 10.2.2a, 10.2.2b)", () => {
    const states = SETUPS.map((x) => searchOpen(x.defs));
    for (const viewer of OTHERS) {
      const views = states.map((s) => getPublicView(s, viewer));
      expect(
        views.map((v) => v.pendingChoice),
        `${viewer}: the open choice, for none, one and three matches`,
      ).toEqual([
        views[0]!.pendingChoice,
        views[0]!.pendingChoice,
        views[0]!.pendingChoice,
      ]);
      expect(views[1], `${viewer}: one match vs none`).toEqual(views[0]);
      expect(views[2], `${viewer}: three matches vs none`).toEqual(views[0]);
    }
  });
});

describe("Djinn: the search of the stack for a virus program is the Runner's whatever the stack holds (CR 8.7.2e, 10.2.2a, 10.2.2b)", () => {
  const SETUPS: readonly Setup[] = [
    { name: "no virus program", defs: ["corroder", "corroder", "corroder"] },
    { name: "one virus program", defs: ["imp", "corroder", "corroder"] },
    { name: "three virus programs", defs: ["imp", "datasucker", "parasite"] },
  ];
  const VIRUS = new Set(["imp", "datasucker", "parasite"]);
  const matchingIn = (defs: readonly string[]) =>
    STACK_IDS.filter((_, i) => VIRUS.has(defs[i]!));

  /** The Runner's action with Djinn installed by a legal install and `defs` on top of the stack. */
  function build(defs: readonly string[]): GameState {
    let s = newGame({ grip: ["djinn"] });
    defs.forEach((defId, i) =>
      putCard(s, defId, "runner:stack", { id: STACK_IDS[i], index: i }),
    );
    s = toRunnerAction(s);
    // Credits for Djinn's install cost (2) and its ability (1); how the
    // Runner came by them is not what the test is about.
    s.runner.credits = 10;
    s = runnerInstall(s, "djinn-1");
    return toRunnerAction(s);
  }

  /** Use Djinn's ability: the search is next. */
  function searchOpen(defs: readonly string[]): GameState {
    const s = build(defs);
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "djinn-1",
    );
    if (!use) throw new Error("Djinn's ability is not listed");
    return step(s, use);
  }

  for (const setup of SETUPS) {
    it(`the Runner is asked what to find when the stack holds ${setup.name} (CR 8.7.2e)${setup.name === "three virus programs" ? " [control]" : ""}`, () => {
      const s = searchOpen(setup.defs);
      expect(
        s.pendingChoice?.chooser,
        "a choice is open for the Runner after Djinn's ability is used",
      ).toBe("runner");
    });
  }

  for (const setup of SETUPS.filter((x) => matchingIn(x.defs).length > 0)) {
    it(`the Runner may find nothing when the stack holds ${setup.name} (CR 8.7.2e)`, () => {
      const s = searchOpen(setup.defs);
      expect(
        someOptionFindsNothing(s, matchingIn(setup.defs)),
        "some answer to the search leaves every virus program in the stack",
      ).toBe(true);
    });
  }

  it("the Corp's and a spectator's view while the search is open are the same whether the stack holds zero, one or three virus programs (CR 10.2.2a, 10.2.2b)", () => {
    const states = SETUPS.map((x) => searchOpen(x.defs));
    for (const viewer of OTHERS) {
      const views = states.map((s) => getPublicView(s, viewer));
      expect(
        views.map((v) => v.pendingChoice),
        `${viewer}: the open choice, for none, one and three matches`,
      ).toEqual([
        views[0]!.pendingChoice,
        views[0]!.pendingChoice,
        views[0]!.pendingChoice,
      ]);
      expect(views[1], `${viewer}: one match vs none`).toEqual(views[0]);
      expect(views[2], `${viewer}: three matches vs none`).toEqual(views[0]);
    }
  });
});
