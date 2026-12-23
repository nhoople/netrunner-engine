/**
 * During a Light the Fire! run, a rezzed Chairman Hiro in the root of the
 * attacked server has no abilities, so it does not lower the Runner's
 * maximum hand size; when the run is successful it is trashed to Archives
 * (CR 5.5.3a, 5.5.3b, card text).
 *
 * - Light the Fire!: "[click], [trash], suffer 1 core damage: Run a remote
 *   server. During that run, cards in the root of the attacked server lose
 *   all abilities. When that run is successful, trash all cards in the
 *   root of the attacked server."
 * - Chairman Hiro: "The Runner gets -2 maximum hand size. When this asset is
 *   trashed from anywhere while being accessed, add it to the Runner's
 *   score area as an agenda worth 2 agenda points."
 * - Fall Guy: "[trash]: Gain 2[credit]."
 * - CR 5.5.3a: the maximum hand size starts at 5; CR 5.5.3b: each core
 *   damage lowers it by 1.
 *
 * Set up by legal actions only: the Corp installs Chairman Hiro in a new
 * remote server with no ice and rezzes it; the Runner installs Light the
 * Fire! and Fall Guy and uses Light the Fire! on Hiro's server. Fall Guy's
 * trash ability, used in the run's first paid ability window, makes the
 * game work the hand size out again while the run is in progress.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState, ServerId } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIRO = "chairman-hiro-1";
const LTF = "light-the-fire-1";
const FALL_GUY = "fall-guy-1";

function maxHandSize(s: GameState): number {
  const seen = getPublicView(s, "runner").self.maxHandSize;
  expect(getPublicView(s, "corp").opponent.maxHandSize).toBe(seen);
  return seen;
}

/**
 * The Runner's first turn, right after using Light the Fire! on Chairman
 * Hiro's server and Fall Guy's trash ability in that run's first paid
 * ability window, before the run succeeds.
 */
function afterFallGuyDuringTheRun(): { s: GameState; server: ServerId } {
  let s = newGame({
    hq: ["chairman-hiro"],
    grip: ["light-the-fire", "fall-guy"],
  });
  s = corpInstall(s, HIRO, "new");
  s = rez(s, HIRO);
  const server = serverOf(s, HIRO);
  expect(s.servers[server]!.ice).toEqual([]);
  s = endTurn(s);

  s = runnerInstall(s, LTF);
  s = runnerInstall(s, FALL_GUY);
  expect(s.runner.credits).toBe(4);
  s = act(s, {
    type: "use_paid_ability",
    cardId: LTF,
    abilityId: "ltf-run",
    serverId: server,
  });
  expect(s.run?.attackedServerId).toBe(server);
  expect(s.cards[LTF]!.zone).toBe("runner:heap");
  expect(s.runner.coreDamage).toBe(1);
  // Light the Fire!'s core damage: 5 - 1 - 2 for Chairman Hiro.
  expect(maxHandSize(s)).toBe(2);

  s = act(s, {
    type: "use_paid_ability",
    cardId: FALL_GUY,
    abilityId: "fall-guy-credits",
  });
  expect(s.run?.attackedServerId).toBe(server);
  expect(s.cards[FALL_GUY]!.zone).toBe("runner:heap");
  expect(s.runner.credits).toBe(6);
  expect(s.cards[HIRO]!.rezzed).toBe(true);
  return { s, server };
}

describe("During a Light the Fire! run the root cards have no abilities (CR 5.5.3b, card text)", () => {
  it.skip("during the run, Chairman Hiro gives no -2: maximum hand size 4 (5 - 1) right after Fall Guy is trashed (CR 5.5.3a, 5.5.3b; filed, area 10)", () => {
    const { s } = afterFallGuyDuringTheRun();
    expect(maxHandSize(s)).toBe(4);
  });

  it.skip("the run succeeds, Chairman Hiro is trashed to Archives, not scored, and the maximum hand size is still 4 (CR 5.5.3a, 5.5.3b; filed, area 10)", () => {
    let { s } = afterFallGuyDuringTheRun();
    s = passRun(s);
    expect(s.run).toBeNull();
    expect(s.cards[HIRO]!.zone).toBe("corp:archives");
    expect(s.corp.discardPile).toContain(HIRO);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.runner.coreDamage).toBe(1);
    expect(maxHandSize(s)).toBe(4);
  });
});
