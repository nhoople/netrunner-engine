/**
 * René "Loup" Arcemont: Party Animal: "The first time each turn you trash a
 * card you are accessing, gain 1[credit] and draw 1 card."
 * Mâché: "The first time you trash an accessed card each turn, you may place
 * power counters on Mâché equal to that card's trash cost."
 *
 * Each is a trigger condition (CR 9.3.2b: "ordinal phrases such as 'the first
 * time'"): it is met by the trash itself, whatever trashes the accessed card
 * (paying its trash cost, Imp, Carnivore), and only the first time each turn.
 * The ability resolves after the trash (CR 9.6.2: an instance becomes pending
 * once its condition is met; official ruling on Carnivore and Loup: "The
 * Runner must fully resolve Carnivore's ability before the trigger condition
 * on Loup's ability is met"). A blank Loup has no ability (CR 9.12.1d).
 *
 * Every game is set up by legal moves (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { unblankedThenBlanked } from "../../blanked/blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const LOUP = "rene-loup-arcemont-party-animal";
const LOUP_ID = `${LOUP}-1`;
const PAD_1 = "pad-campaign-1";
const PAD_2 = "pad-campaign-2";
const TOP = "easy-mark-1";

interface Board {
  s: GameState;
  remote1: ServerId;
  remote2: ServerId;
}

/**
 * Two PAD Campaigns (trash cost 4), each alone in a new remote. The Runner
 * installs `rig`, has `grip` beside it, two Easy Marks on top of the stack,
 * and 10 credits.
 */
function board(opts: {
  identity?: string;
  rig: readonly string[];
  grip?: readonly string[];
}): Board {
  let s = newGame({
    hq: ["pad-campaign", "pad-campaign"],
    grip: [...opts.rig, ...(opts.grip ?? [])],
    stack: ["easy-mark", "easy-mark"],
    runnerIdentity: opts.identity,
  });
  s = corpInstall(s, PAD_1, "new");
  const remote1 = serverOf(s, PAD_1);
  s = corpInstall(s, PAD_2, "new");
  const remote2 = serverOf(s, PAD_2);
  s = toRunnerAction(endTurn(s));
  // Set directly: enough to install the rig and pay a trash cost of 4; how
  // the Runner got the credits is not what these tests are about.
  s.runner.credits = 20;
  for (const id of opts.rig) s = runnerInstall(s, `${id}-1`);
  s.runner.credits = 10;
  expect(s.runner.deck[0]).toBe(TOP);
  return { s, remote1, remote2 };
}

/** Run on `server` and access `cardId` there, without passing any window. */
function accessIn(s: GameState, server: ServerId, cardId: string): GameState {
  s = startRun(s, server, "breach", null);
  const accessed = applyAction(s, { type: "access_card", cardId });
  if (!accessed.ok) throw new Error(accessed.error);
  return accessed.state;
}

const trashByPaying = (s: GameState, cardId: string) =>
  act(s, { type: "trash_accessed", cardId });
const trashWithImp = (s: GameState, cardId: string) =>
  act(s, { type: "access_trash_with_virus", cardId });

describe("René 'Loup' Arcemont: the first access trash each turn gains 1 credit and draws 1 card (CR 9.3.2b, 9.6.2)", () => {
  it("trashing an accessed PAD Campaign by paying its trash cost: pay 4, gain 1, draw 1 (CR 9.3.2b, 7.1.5)", () => {
    const { s: start, remote1 } = board({ identity: LOUP, rig: [] });
    const s = accessIn(start, remote1, PAD_1);
    const before = snapshot(s);
    const after = trashByPaying(s, PAD_1);
    expectStateDelta(before, after, {
      [`cards.${PAD_1}.zone`]: { to: "corp:archives" },
      "runner.credits": -4 + 1,
      [`cards.${TOP}.zone`]: { from: "runner:stack", to: "runner:grip" },
    });
  });

  it("trashing an accessed PAD Campaign with Imp: gain 1, draw 1 (CR 9.3.2b, 1.19.1)", () => {
    const { s: start, remote1 } = board({ identity: LOUP, rig: ["imp"] });
    const s = accessIn(start, remote1, PAD_1);
    const before = snapshot(s);
    const after = trashWithImp(s, PAD_1);
    expectStateDelta(before, after, {
      [`cards.${PAD_1}.zone`]: { to: "corp:archives" },
      "runner.credits": 1,
      [`cards.${TOP}.zone`]: { from: "runner:stack", to: "runner:grip" },
    });
  });

  it("trashing an accessed PAD Campaign with Carnivore: the card is drawn only after Carnivore's grip cost is paid (CR 9.6.2, ruling 2021-10-11)", () => {
    const { s: start, remote1 } = board({
      identity: LOUP,
      rig: ["carnivore"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    let s = accessIn(start, remote1, PAD_1);
    const before = snapshot(s);
    s = act(s, { type: "access_trash_from_grip" });
    for (const id of ["sure-gamble-1", "sure-gamble-2"]) {
      if (s.pendingChoice && s.runner.hand.includes(id)) {
        // Choosing the cost: Loup has not drawn yet.
        expect(s.cards[TOP]!.zone).toBe("runner:stack");
        s = act(s, { type: "choose_option", optionId: `cost-card:${id}` });
      }
    }
    expectStateDelta(before, s, {
      [`cards.${PAD_1}.zone`]: { to: "corp:archives" },
      "runner.credits": 1,
      [`cards.${TOP}.zone`]: { from: "runner:stack", to: "runner:grip" },
      "cards.sure-gamble-1.zone": { to: "runner:heap" },
      "cards.sure-gamble-2.zone": { to: "runner:heap" },
    });
  });

  it("a second access trash the same turn gains and draws nothing (CR 9.3.2b, 'the first time each turn')", () => {
    const {
      s: start,
      remote1,
      remote2,
    } = board({
      identity: LOUP,
      rig: ["imp"],
    });
    let s = trashWithImp(accessIn(start, remote1, PAD_1), PAD_1);
    s = toRunnerAction(s);
    expect(s.cards[TOP]!.zone).toBe("runner:grip");
    s = accessIn(s, remote2, PAD_2);
    const before = snapshot(s);
    const after = trashByPaying(s, PAD_2);
    expectStateDelta(before, after, {
      [`cards.${PAD_2}.zone`]: { to: "corp:archives" },
      "runner.credits": -4,
    });
    expect(after.cards["easy-mark-2"]!.zone).toBe("runner:stack");
    expect(after.runner.hand).toEqual(before.runner.hand);
  });

  it("a blank Loup does not trigger on an Imp trash; the same Loup unblanked gains 1 and draws 1 (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        const { s, remote1 } = board({ identity: LOUP, rig: ["imp"] });
        return accessIn(s, remote1, PAD_1);
      },
      LOUP_ID,
      (s) => trashWithImp(s, PAD_1),
    );
    expectStateDelta(unblanked.before, unblanked.after, {
      "runner.credits": 1,
      [`cards.${TOP}.zone`]: { from: "runner:stack", to: "runner:grip" },
    });
    expect(blanked.after.cards[PAD_1]!.zone).toBe("corp:archives");
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
    expect(blanked.after.cards[TOP]!.zone).toBe("runner:stack");
    expect(blanked.after.runner.hand).toEqual(blanked.before.runner.hand);
  });
});

describe("Mâché: the first access trash each turn may place power counters equal to the card's trash cost (CR 9.3.2b, 9.6.2)", () => {
  const MACHE = "mache-1";

  /** Answer Mâché's "may" with yes; the trashed card is already in Archives. */
  function placeCounters(s: GameState, trashed: string): GameState {
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain("place-power");
    expect(s.cards[trashed]!.zone).toBe("corp:archives");
    return act(s, { type: "choose_option", optionId: "place-power" });
  }

  it("trashing an accessed PAD Campaign by paying its trash cost places 4 power counters on Mâché, after the trash (CR 9.6.2)", () => {
    const { s: start, remote1 } = board({ rig: ["mache"] });
    const s = trashByPaying(accessIn(start, remote1, PAD_1), PAD_1);
    const before = snapshot(s);
    const after = placeCounters(s, PAD_1);
    expect(after.cards[MACHE]!.powerCounters).toBe(4);
    expect(after.runner.credits).toBe(before.runner.credits);
  });

  it("trashing an accessed PAD Campaign with Imp places 4 power counters on Mâché: its trash cost, though no credits were paid (CR 9.3.2b)", () => {
    const { s: start, remote1 } = board({ rig: ["mache", "imp"] });
    const s = trashWithImp(accessIn(start, remote1, PAD_1), PAD_1);
    const after = placeCounters(s, PAD_1);
    expect(after.cards[MACHE]!.powerCounters).toBe(4);
    expect(after.runner.credits).toBe(10);
  });

  it("a second access trash the same turn offers Mâché nothing (CR 9.3.2b, 'the first time ... each turn')", () => {
    const { s: start, remote1, remote2 } = board({ rig: ["mache", "imp"] });
    let s = trashWithImp(accessIn(start, remote1, PAD_1), PAD_1);
    s = toRunnerAction(placeCounters(s, PAD_1));
    expect(s.cards[MACHE]!.powerCounters).toBe(4);
    s = trashByPaying(accessIn(s, remote2, PAD_2), PAD_2);
    expect(s.cards[PAD_2]!.zone).toBe("corp:archives");
    expect(s.pendingChoice).toBeNull();
    s = toRunnerAction(s);
    expect(s.cards[MACHE]!.powerCounters).toBe(4);
  });
});
