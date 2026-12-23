/**
 * An upgrade the Corp installs in the root of HQ during a breach, once a
 * rezzed Flagship there has used up the Runner's accesses, cannot become a
 * candidate for access.
 *
 * - Flagship: "Persistent → During each run against this server, the Runner
 *   cannot access more than 1 card other than this upgrade."
 * - CR 7.4.2: "If at any time the Runner is prohibited from accessing an
 *   object, that object ceases to be a candidate. It cannot become a candidate
 *   as long as accessing it remains prohibited."
 * - CR 7.4.2b: "as long as the Runner has accessed a card during the indicated
 *   run, they are prohibited from accessing other cards during that run."
 * - CR 7.4.6a: "If a card enters the root of a server during a breach of that
 *   server, the Runner decides whether that card becomes a candidate during
 *   step 10.3.1j of the next checkpoint."
 * - Poétrï Luxury Brands: "Whenever an agenda is stolen, you may install 1
 *   non-agenda card from HQ."
 *
 * All by legal actions: Flagship is installed in the root of HQ, and rezzed or
 * not. The Runner runs HQ, accesses the agenda there and steals it, and Poétrï
 * installs Experiential Data from HQ in the root of HQ. The rules do not say
 * whether the Runner is still asked to declare a card they may not access, so
 * the test answers yes if asked and does not mind if they are not.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import { act, corpInstall, endTurn, newGame, rez } from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import { drive, must, optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const FLAGSHIP = "flagship-1";
const AGENDA = "hostile-takeover-1";
const UPGRADE = "experiential-data-1";

/** The card ids `legalActions` offers the Runner to access now. */
function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

const choosingAccess = (s: GameState) =>
  !s.pendingChoice && accessOffers(s).length > 0;

/**
 * Play to the Runner's next choice of a card after the upgrade entered the
 * root of HQ, answering yes if they are asked to declare it.
 */
function upgradeEntersRoot(flagshipRezzed: boolean): GameState {
  // The mandatory draw is the agenda, on top of R&D.
  let s = newGame({
    corpIdentity: "poetri-luxury-brands-all-the-rage",
    hq: ["flagship", "experiential-data"],
    rd: ["hostile-takeover"],
  });
  // Enough to rez Flagship; where the credits came from is not tested.
  s.corp.credits = 20;
  s = corpInstall(s, FLAGSHIP, { root: "hq" });
  if (flagshipRezzed) s = rez(s, FLAGSHIP);
  s = endTurn(s);
  s = walk(act(s, { type: "basic_run", serverId: "hq" }), choosingAccess);
  expect(s.cards[FLAGSHIP]!.rezzed).toBe(flagshipRezzed);
  expect(anyOrder(accessOffers(s))).toEqual(
    anyOrder([FLAGSHIP, HQ_RANDOM_CANDIDATE]),
  );

  s = accessFromHq(s, AGENDA);
  s = must(
    s,
    legalActions(s).find((a) => a.type === "steal_agenda")!,
  );
  expect(s.runner.scoreArea).toEqual([AGENDA]);
  s = drive(s, () => false);
  s = pick(s, `choose-card:${UPGRADE}`);
  s = pick(s, "install-dest-trash:hq");
  s = pick(s, "choose-cards-done");
  expect(s.servers["hq"]!.root).toEqual([FLAGSHIP, UPGRADE]);

  s = walk(s, choosingAccess, {
    answer: (x) => optionIds(x).find((id) => id.startsWith("root-access:yes:")),
  });
  expect(s.run).not.toBeNull();
  return s;
}

describe("an upgrade enters the root of HQ after the Runner accessed a card there (CR 7.4.2, 7.4.2b, 7.4.6a)", () => {
  it.skip("Flagship: once the Runner has accessed a card, an upgrade installed in its root is not offered for access, and choosing it is refused (filed, area 11, CR 7.4.2, 7.4.2b)", () => {
    const s = upgradeEntersRoot(true);
    const result = applyAction(s, { type: "access_card", cardId: UPGRADE });
    expect({ offered: accessOffers(s), accepted: result.ok }).toEqual({
      offered: [FLAGSHIP],
      accepted: false,
    });
  });

  it("control: while Flagship is unrezzed, the upgrade is offered after a yes and can be accessed (CR 7.4.6a)", () => {
    const s = upgradeEntersRoot(false);
    expect(anyOrder(accessOffers(s))).toEqual(anyOrder([FLAGSHIP, UPGRADE]));
    const result = applyAction(s, { type: "access_card", cardId: UPGRADE });
    expect(result.ok).toBe(true);
    expect(result.ok && result.state.run?.accessingCardId).toBe(UPGRADE);
  });
});
