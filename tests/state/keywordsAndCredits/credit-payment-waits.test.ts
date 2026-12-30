/**
 * What an access does after the checkpoint that follows a payment of credits
 * (CR 1.16.3, 10.3.4) when a player answers something there: Heartbeat
 * trashing Cupellation while Cupellation's own ability waits, and Fall Guy
 * answering the trash of a Miss Bones emptied by a trash cost.
 *
 * Written from the Comprehensive Rules and the cards' printed text alone:
 *
 * - Cupellation: "Access → 1[credit]: Host the non-agenda card you are
 *   accessing faceup on this program."
 * - Shackleton Grid: "Once per turn → When the Runner spends credits from
 *   outside their credit pool during a run against this server, you may do 4
 *   meat damage."
 * - Heartbeat: "[interrupt] → Trash 1 of your installed cards: Prevent 1
 *   damage."
 * - Miss Bones: "When there are no credits left on Miss Bones, trash her. Use
 *   these credits to trash installed cards."
 * - Fall Guy: "[interrupt] → [trash]: Prevent a player from trashing another
 *   installed resource."
 *
 * Every position is played with the game builder (tests/helpers/game.ts). Set
 * directly: the Runner's credit pool, the Corp's bad publicity, and the
 * credits left on Miss Bones, since how they got there is not what these
 * tests are about.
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
import type { GameEvent } from "../../../src/state/types/events.js";
import { moveCard } from "../../../src/state/zones.js";
import { CR } from "../../../src/timing/labels.js";
import { ofKind } from "../../helpers/events.js";
import {
  act,
  actWithEvents,
  corpInstall,
  endTurn,
  newGame,
  payWith,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  takeListed,
  takeOffer,
  toRunnerAction,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ASSET = "launch-campaign-1"; // trash cost 2
const trashAsset: Action = { type: "trash_accessed", cardId: ASSET };

describe("Heartbeat trashes a card while Cupellation's ability waits for Shackleton Grid's damage (CR 1.16.3, 10.3.4)", () => {
  const GRID = "shackleton-grid-1";
  const CUPELLATION = "cupellation-1";
  const HEARTBEAT = "heartbeat-1";
  const CORRODER = "corroder-1";
  const hostAsset: Action = {
    type: "access_host_non_agenda_faceup",
    cardId: ASSET,
  };
  const heartbeat: Action = {
    type: "use_paid_ability",
    cardId: HEARTBEAT,
    abilityId: "heartbeat-prevent",
  };
  const accept: Action = { type: "accept_damage" };
  const trashFor = (cardId: string): Action => ({
    type: "choose_option",
    optionId: `hb:${cardId}`,
  });
  /**
   * The Runner, with 4 cards in the grip and 3 credits, accesses the asset in
   * the rezzed Shackleton Grid's server, pays Cupellation's credit from the
   * bad publicity fund, and the Corp does 4 meat damage, now pending. The
   * Grid is still to be accessed, so the run goes on after this access.
   */
  function damagePending(...more: string[]): GameState {
    let s = newGame({
      hq: ["launch-campaign", "shackleton-grid"],
      // The default Runner card is the first card in the grip.
      grip: ["cupellation", "heartbeat", "corroder", ...diesels(3), ...more],
    });
    s = corpInstall(s, ASSET, "new");
    const root = serverOf(s, ASSET);
    s = endTurn(rez(corpInstall(s, GRID, { root }), GRID));
    s.runner.clicks += more.length;
    s.runner.credits += 2 * more.length;
    for (const id of [
      CUPELLATION,
      HEARTBEAT,
      CORRODER,
      ...more.map((x) => `${x}-1`),
    ]) {
      s = runnerInstall(s, id);
    }
    s.corp.badPublicity = 1;
    s.runner.credits = 3;
    s = runToAccess(s, root, ASSET);
    expect(s.runner.hand).toHaveLength(4);
    s = payWith(act(s, hostAsset), 1);
    expect(s.pendingChoice).toMatchObject({ chooser: "corp", sourceId: GRID });
    s = takeOffer(s);
    expect(s.badPublicityFund, "the credit is paid").toBe(0);
    expect(s.cards[ASSET]!.zone).toMatch(/^server:.+:root$/);
    return s;
  }

  const diesels = (n: number) => Array<string>(n).fill("diesel");

  /**
   * The Runner uses Heartbeat once, trashing `cardId` as its cost while the
   * damage is pending, and takes the rest of the damage, before Cupellation's
   * ability resolves.
   */
  function heartbeatTrashes(cardId: string): GameState {
    let s = takeListed(damagePending(), heartbeat).state;
    s = takeListed(s, trashFor(cardId)).state;
    s = takeListed(s, accept).state;
    expect(s.cards[cardId]!.zone).toBe("runner:heap");
    return s;
  }

  /** The run goes on to access the Grid, then ends, with nothing more paid. */
  function expectRunGoesOn(s: GameState): void {
    expect(s.runner.credits).toBe(3);
    const next = walk(s, (x) => !x.run || x.run.accessingCardId === GRID);
    expect(next.run?.accessingCardId, "the next access").toBe(GRID);
    const ended = walk(next, (x) => !x.run);
    expect(ended.done).toBe(false);
    expect(ended.runner.credits).toBe(3);
  }

  it("the Runner pays Heartbeat's cost while the damage is pending, and suffers 3 of the 4 (CR 9.5.7b, 9.9.6b)", () => {
    let s = takeListed(damagePending(), heartbeat).state;
    expect(legalActions(s)).toContainEqual(trashFor(CORRODER));
    // Nothing else is done with the damage until the cost is paid.
    expect(legalActions(s)).not.toContainEqual(accept);
    expect(applyAction(s, accept).ok).toBe(false);
    s = takeListed(s, trashFor(CORRODER)).state;
    s = takeListed(s, accept).state;
    expect(s.runner.hand).toHaveLength(1);
  });

  it("while Heartbeat's cost is asked for, only an option it lists is taken (CR 9.5.2)", () => {
    const s = takeListed(damagePending(), heartbeat).state;
    const refused = applyAction(s, accept);
    expect(refused).toMatchObject({
      ok: false,
      error: "Pending choice for runner — resolve with choose_option.",
      cites: [CR.paidAbility],
    });
    expect(applyAction(s, trashFor("no-such-card")).ok).toBe(false);
  });

  it("Wasteland pays for the card Heartbeat trashes while the damage still waits (CR 9.9.4c)", () => {
    const s = takeListed(damagePending("wasteland"), heartbeat).state;
    const paid = takeListed(s, trashFor(CORRODER)).state;
    expect(paid.cards[CORRODER]!.zone).toBe("runner:heap");
    expect(paid.pendingDamage).not.toBeNull();
    expect(paid.runner.credits).toBe(s.runner.credits + 1);
  });

  it("when Heartbeat trashes Cupellation, the accessed card is not hosted and stays installed in its server, and the run goes on (CR 1.12.1, 1.16.3, 9.1.4)", () => {
    const s = heartbeatTrashes(CUPELLATION);
    expect(s.cards[ASSET]!.zone).toMatch(/^server:.+:root$/);
    expect(s.cards[ASSET]!.hostId ?? null).toBeNull();
    expect(s.corp.discardPile).not.toContain(ASSET);
    // The one mid-access ability of this access is used (CR 7.1.4).
    expect(legalActions(s)).not.toContainEqual(trashAsset);
    expectRunGoesOn(s);
    expect(toRunnerAction(s).cards[ASSET]!.zone).toMatch(/^server:.+:root$/);
  });

  it("control: when Heartbeat trashes Corroder, the accessed card is hosted on Cupellation, and the run goes on (CR 1.13.2b, 7.1.7)", () => {
    const s = heartbeatTrashes(CORRODER);
    expect(s.cards[ASSET]!.hostId).toBe(CUPELLATION);
    expect(s.cards[ASSET]!.faceup).toBe(true);
    expect(s.cards[ASSET]!.zone).not.toMatch(/^server:/);
    expect(s.corp.discardPile).not.toContain(ASSET);
    expect(s.run?.accessingCardId ?? null).toBeNull();
    expectRunGoesOn(s);
  });
});

describe("Miss Bones, emptied by a trash cost, is trashed after the cost is paid and before the accessed card is (CR 1.10.4b, 1.16.3, 10.3.4)", () => {
  const BONES = "miss-bones-1";
  const FALL_GUY = "fall-guy-1";
  const HERRINGS = "red-herrings-1";
  const useFallGuy: Action = {
    type: "use_paid_ability",
    cardId: FALL_GUY,
    abilityId: "fall-guy-prevent",
  };
  const decline: Action = { type: "accept_installed_trash" };

  /**
   * The Runner, with 5 credits, Fall Guy and `left` credits on Miss Bones,
   * accesses the installed asset and pays its trash cost of 2 from Miss
   * Bones. An unrezzed Red Herrings is still to be accessed, so the run goes
   * on after this access.
   */
  function paid(left: number): { state: GameState; events: GameEvent[] } {
    let s = newGame({
      hq: ["launch-campaign", "red-herrings"],
      grip: ["miss-bones", "fall-guy"],
    });
    s = corpInstall(s, ASSET, "new");
    const root = serverOf(s, ASSET);
    s = endTurn(corpInstall(s, HERRINGS, { root }));
    s = runnerInstall(runnerInstall(s, BONES), FALL_GUY);
    s.cards[BONES]!.hostedCredits = left;
    s.runner.credits = 5;
    s = act(runToAccess(s, root, ASSET), trashAsset);
    const after = actWithEvents(s, {
      type: "choose_option",
      optionId: "credit-source:2",
    });
    expect(after.state.cards[BONES]!.hostedCredits ?? 0).toBe(left - 2);
    expect(after.state.runner.credits).toBe(5);
    return after;
  }

  /** Miss Bones is empty, the Runner may use Fall Guy, and they answer. */
  function answered(answer: Action): {
    state: GameState;
    trashed: string[];
  } {
    const asked = paid(2);
    expect(legalActions(asked.state)).toContainEqual(useFallGuy);
    const after = actWithEvents(asked.state, answer);
    const events = [...asked.events, ...after.events];
    return {
      state: after.state,
      trashed: ofKind(events, "trash_card").map((e) => e.card),
    };
  }

  /** The asset is trashed, 2 credits were paid in all, and the run ends as usual. */
  function expectFinished(s: GameState): void {
    expect(s.corp.discardPile).toEqual([ASSET]);
    const next = walk(s, (x) => !x.run || x.run.accessingCardId === HERRINGS);
    expect(next.run?.accessingCardId, "the next access").toBe(HERRINGS);
    const later = toRunnerAction(next);
    expect(later.runner.credits).toBe(5);
    expect(later.corp.discardPile).toEqual([ASSET]);
  }

  it("while the Runner may use Fall Guy, the cost is paid and the accessed card is still installed (CR 1.16.3, 9.6.5a)", () => {
    const { state: s } = paid(2);
    expect(legalActions(s)).toContainEqual(useFallGuy);
    expect(s.cards[BONES]!.zone).toBe("runner:installed");
    expect(s.cards[ASSET]!.zone).toMatch(/^server:.+:root$/);
    expect(s.corp.discardPile).toEqual([]);
  });

  it("when the Runner uses Fall Guy, it is trashed first, then the accessed card is trashed once and nothing is paid twice (CR 9.6.5a, 9.9.5)", () => {
    const { state: s, trashed } = answered(useFallGuy);
    expect(s.runner.discardPile).toContain(FALL_GUY);
    expect(trashed.filter((id) => id === ASSET)).toHaveLength(1);
    expectFinished(s);
    expect(trashed.indexOf(FALL_GUY)).toBeLessThan(trashed.indexOf(ASSET));
  });

  it("after Fall Guy prevents it once, Miss Bones is still empty, so her ability trashes her before the accessed card is trashed (CR 9.6.7, 9.6.7c, 10.3.3)", () => {
    const { state: s, trashed } = answered(useFallGuy);
    expect(s.cards[BONES]!.zone).toBe("runner:heap");
    expect(trashed).toEqual([FALL_GUY, BONES, ASSET]);
  });

  it("when the Runner declines, Miss Bones is trashed, then the accessed card is trashed once and nothing is paid twice (CR 1.16.3, 9.6.5a)", () => {
    const { state: s, trashed } = answered(decline);
    expect(s.cards[BONES]!.zone).toBe("runner:heap");
    expect(s.cards[FALL_GUY]!.zone).toBe("runner:installed");
    expectFinished(s);
    expect(trashed).toEqual([BONES, ASSET]);
  });

  it("when the accessed asset has left the server before the Runner declines, the access is over and it is not trashed (CR 7.1.7, 1.12.1)", () => {
    const { state: asked } = paid(2);
    // No pinned card moves it in this window, so the test moves it itself.
    moveCard(asked, ASSET, "corp:hq");
    const s = act(asked, decline);
    expect(s.cards[ASSET]!.zone).toBe("corp:hq");
    expect(s.corp.discardPile).toEqual([]);
    const next = walk(s, (x) => !x.run || x.run.accessingCardId === HERRINGS);
    expect(next.run?.accessingCardId, "the next access").toBe(HERRINGS);
  });

  it("control: with 1 credit left on Miss Bones, nobody is asked and the accessed card is trashed (CR 1.10.4b, 9.6.7b)", () => {
    const { state: s, events } = paid(3);
    expect(s.pendingChoice).toBeNull();
    expect(legalActions(s)).not.toContainEqual(useFallGuy);
    expect(s.cards[BONES]!.zone).toBe("runner:installed");
    expect(ofKind(events, "trash_card").map((e) => e.card)).toEqual([ASSET]);
    expectFinished(s);
  });
});
