/**
 * CR 7.1.5b: "The Runner cannot trash or pay the trash cost of a card in the
 * Corp's discard pile, either with the basic trash ability or with other
 * mid-access abilities."
 *
 * A PAD Campaign (trash cost 4) accessed in Archives cannot be trashed by
 * paying its trash cost (the basic trash ability, CR 7.1.5), nor by Salsette
 * Slums ("Pay the trash cost of the card you are accessing: Remove that card
 * from the game"), Imp ("Hosted virus counter: Trash the card you are
 * accessing") or Carnivore ("Trash 2 cards from your grip: Trash the card you
 * are accessing"). The control: the same rig and the same card accessed in a
 * remote server, where each of those abilities is offered and works.
 *
 * Set up by legal moves (tests/helpers/game.ts): the Corp discards PAD
 * Campaigns to hand size at the end of its turn (CR 5.6.4), so one is in
 * Archives; another is installed in a remote.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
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

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const IN_REMOTE = "pad-campaign-2";
// The Corp discards the cards drawn last to hand size (tests/helpers/game.ts).
const IN_ARCHIVES = "pad-campaign-8";
const SLUMS = "salsette-slums-1";
const IMP = "imp-1";
const CARNIVORE = "carnivore-1";
const GRIP_COST = ["sure-gamble-1", "sure-gamble-2"];

/** The action types that trash or remove the card being accessed. */
const TRASHING: readonly Action["type"][] = [
  "trash_accessed",
  "access_rfg_paying_trash_cost",
  "access_trash_with_virus",
  "access_trash_from_grip",
];

/**
 * The Corp installs one PAD Campaign in a remote and discards others to hand
 * size; the Runner installs Salsette Slums, Imp and Carnivore and has 2 Sure
 * Gambles left in the grip. Returns the state at the Runner's second click
 * left, ready to run.
 */
function rig(): { s: GameState; remote: ServerId } {
  let s = newGame({
    hq: Array<string>(8).fill("pad-campaign"),
    grip: ["salsette-slums", "imp", "carnivore", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, IN_REMOTE, "new");
  const remote = serverOf(s, IN_REMOTE);
  s = toRunnerAction(endTurn(s));
  // Set directly: enough credits to install the rig and still pay a trash
  // cost of 4; how the Runner got them is not what this test is about.
  s.runner.credits = 20;
  s = runnerInstall(s, SLUMS);
  s = runnerInstall(s, IMP);
  s = runnerInstall(s, CARNIVORE);
  return { s, remote };
}

function trashingOffered(s: GameState, cardId: string): Action[] {
  return legalActions(s).filter(
    (a) =>
      TRASHING.includes(a.type) && (!("cardId" in a) || a.cardId === cardId),
  );
}

describe("No ability trashes a card accessed in Archives (CR 7.1.5b)", () => {
  it("a PAD Campaign accessed in Archives cannot be trashed by its trash cost, Salsette Slums, Imp or Carnivore (CR 7.1.5b)", () => {
    let { s } = rig();
    expect(s.corp.discardPile).toContain(IN_ARCHIVES);
    s = startRun(s, "archives", "breach", null);
    const beforeAccess = s;
    const accessed = applyAction(s, {
      type: "access_card",
      cardId: IN_ARCHIVES,
    });
    expect(accessed.ok).toBe(true);
    if (!accessed.ok) return;
    s = accessed.state;

    expect(trashingOffered(s, IN_ARCHIVES)).toEqual([]);
    for (const action of [
      { type: "trash_accessed", cardId: IN_ARCHIVES },
      {
        type: "access_rfg_paying_trash_cost",
        cardId: IN_ARCHIVES,
        slumsId: SLUMS,
      },
      { type: "access_trash_with_virus", cardId: IN_ARCHIVES },
      { type: "access_trash_from_grip" },
    ] as Action[]) {
      expect(applyAction(s, action).ok, action.type).toBe(false);
    }

    // Nothing was paid and the card is still in Archives.
    expect(s.cards[IN_ARCHIVES]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(beforeAccess.runner.credits);
    expect(s.cards[IMP]!.virusCounters).toBe(2);
    expect(s.runner.hand).toEqual(beforeAccess.runner.hand);
  });

  it("control: the same PAD Campaign rig accessed in a remote server offers each of those abilities, and each trashes or removes it (CR 7.1.5, 7.1.4)", () => {
    const { s: start, remote } = rig();
    let s = start;
    s = startRun(s, remote, "breach", null);
    const accessed = applyAction(s, { type: "access_card", cardId: IN_REMOTE });
    expect(accessed.ok).toBe(true);
    if (!accessed.ok) return;
    s = accessed.state;

    const offered = trashingOffered(s, IN_REMOTE).map((a) => a.type);
    expect([...offered].sort()).toEqual([...TRASHING].sort());

    const basic = act(s, { type: "trash_accessed", cardId: IN_REMOTE });
    expect(basic.cards[IN_REMOTE]!.zone).toBe("corp:archives");
    expect(basic.runner.credits).toBe(s.runner.credits - 4);

    const slums = act(s, {
      type: "access_rfg_paying_trash_cost",
      cardId: IN_REMOTE,
      slumsId: SLUMS,
    });
    expect(slums.cards[IN_REMOTE]!.zone).toBe("removed-from-game");
    expect(slums.runner.credits).toBe(s.runner.credits - 4);

    const imp = act(s, { type: "access_trash_with_virus", cardId: IN_REMOTE });
    expect(imp.cards[IN_REMOTE]!.zone).toBe("corp:archives");
    expect(imp.cards[IMP]!.virusCounters).toBe(1);

    let carnivore = act(s, { type: "access_trash_from_grip" });
    for (const id of GRIP_COST) {
      if (carnivore.pendingChoice && carnivore.runner.hand.includes(id)) {
        carnivore = act(carnivore, {
          type: "choose_option",
          optionId: `cost-card:${id}`,
        });
      }
    }
    expect(carnivore.cards[IN_REMOTE]!.zone).toBe("corp:archives");
    for (const id of GRIP_COST) {
      expect(carnivore.runner.discardPile).toContain(id);
    }
  });
});
