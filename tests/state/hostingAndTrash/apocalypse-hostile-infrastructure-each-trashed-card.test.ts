/**
 * Apocalypse: "Play only if you made a successful run on HQ, R&D and
 * Archives this turn. Trash all installed Corp cards. Turn all installed
 * Runner cards facedown."
 * Hostile Infrastructure: "Whenever the Runner trashes a Corp card
 * (including Hostile Infrastructure), do 1 net damage."
 *
 * CR 9.12.2a: an effect that acts on a set of cards for a single purpose
 * acts on all of them together; Hostile Infrastructure "sees both trashed
 * cards and becomes pending twice".
 * CR 1.14.5a, first example: Apocalypse does not say who trashes, so the
 * Runner trashes and Hostile Infrastructure meets its condition.
 * CR 9.1.8g: Hostile Infrastructure's ability stays active in Archives
 * until the instances its own trash created resolve; CR 9.6.2: each
 * instance resolves on its own; CR 10.3.1a: the checkpoint looks at the
 * changes since the last one.
 *
 * A card installed on Worlds Plaza ("Install an asset from HQ on Worlds
 * Plaza and rez it") is an installed Corp card, so Apocalypse trashes it
 * with the rest, and it counts for Hostile Infrastructure like any other.
 *
 * Every game is set up by legal moves (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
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
  passRun,
  play,
  rez,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const APOCALYPSE = "apocalypse-1";
const HI = "hostile-infrastructure-1";
const PLAZA = "worlds-plaza-1";
const PAD = "pad-campaign-1";

/** Grip cards for the net damage to trash, so the Runner does not flatline. */
const SPARE_GRIP = ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"];

/** The Runner's runs on HQ, R&D and Archives, each one successful (no ice). */
function runAllCentrals(s: GameState): GameState {
  for (const server of ["hq", "rd", "archives"] as ServerId[]) {
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: server });
    s = passRun(s);
  }
  return toRunnerAction(s);
}

describe("Apocalypse trashes every installed Corp card together, and Hostile Infrastructure does 1 net damage for each (CR 9.12.2a, 1.14.5a, 9.1.8g)", () => {
  it.skip("Hostile Infrastructure hosted on Worlds Plaza: Apocalypse trashes Worlds Plaza, Hostile Infrastructure and a PAD Campaign, and the Runner takes 3 net damage (CR 9.12.2a, 10.3.1g, 9.6.2) (filed, cut C: from the findings area 9, Apocalypse's set and hosted cards row; no damage at all)", () => {
    let s = newGame({
      hq: ["worlds-plaza", "hostile-infrastructure", "pad-campaign"],
      grip: ["apocalypse", ...SPARE_GRIP],
    });
    s = corpInstall(s, PLAZA, "new");
    s = rez(s, PLAZA);
    s = act(s, {
      type: "use_paid_ability",
      cardId: PLAZA,
      abilityId: "worlds-plaza-install",
    });
    s = act(s, { type: "choose_option", optionId: `wp:${HI}` });
    // Hostile Infrastructure is installed on Worlds Plaza and rezzed.
    expect(s.cards[HI]!.hostId).toBe(PLAZA);
    expect(s.cards[HI]!.rezzed).toBe(true);
    s = corpInstall(s, PAD, "new");
    s = endTurn(s);
    s = runAllCentrals(s);

    const before = snapshot(s);
    s = play(s, APOCALYPSE);

    for (const id of [PLAZA, HI, PAD]) {
      expect(s.cards[id]!.zone, id).toBe("corp:archives");
    }
    // Apocalypse leaves the grip for the heap, and 3 more grip cards go to
    // the heap: 1 net damage for each of the 3 Corp cards the Runner trashed.
    expectStateDelta(before, s, {
      "runner.hand.length": -4,
      "runner.discardPile.length": 4,
    });
  });

  it("Hostile Infrastructure and a PAD Campaign each in a remote: Apocalypse trashes both and the Runner takes 2 net damage (CR 9.12.2a, 1.14.5a)", () => {
    let s = newGame({
      hq: ["hostile-infrastructure", "pad-campaign"],
      grip: ["apocalypse", ...SPARE_GRIP],
    });
    s = corpInstall(s, HI, "new");
    s = rez(s, HI);
    s = corpInstall(s, PAD, "new");
    s = endTurn(s);
    s = runAllCentrals(s);

    const before = snapshot(s);
    s = play(s, APOCALYPSE);

    for (const id of [HI, PAD]) {
      expect(s.cards[id]!.zone, id).toBe("corp:archives");
    }
    expectStateDelta(before, s, {
      "runner.hand.length": -3,
      "runner.discardPile.length": 3,
    });
  });
});

describe("The Runner trashes Hostile Infrastructure alone on access and still takes 1 net damage (CR 9.1.8g, 10.3.1a)", () => {
  it("trashing an accessed Hostile Infrastructure does 1 net damage (CR 9.1.8g, 10.3.1a)", () => {
    let s = newGame({ hq: ["hostile-infrastructure"], grip: SPARE_GRIP });
    s = corpInstall(s, HI, "new");
    s = rez(s, HI);
    const server = serverOf(s, HI);
    s = endTurn(s);
    // The Runner has 5 credits, Hostile Infrastructure's trash cost.
    expect(s.runner.credits).toBe(5);
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: HI });

    const before = snapshot(s);
    s = act(s, { type: "trash_accessed", cardId: HI });

    expect(s.cards[HI]!.zone).toBe("corp:archives");
    expectStateDelta(before, s, {
      "runner.credits": -5,
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
  });
});
