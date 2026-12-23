/**
 * Accelerated Diagnostics plays a looked-at operation that opens a choice of
 * its own: the choice belongs to the same look, and the Runner and a
 * spectator see the same game whatever the other looked-at cards are.
 *
 * Accelerated Diagnostics: "Look at the top 3 cards of R&D. If any of those
 * cards are operations, you may play them (paying their play cost), ignoring
 * any additional costs. Trash the rest of the unplayed cards you looked at."
 * Attitude Adjustment: "Draw 2 cards. Reveal up to 2 agendas in HQ and/or
 * Archives. Gain 2[credit] for each agenda revealed, then shuffle those
 * agendas into R&D."
 *
 * The Corp alone looks (CR 1.21.2), and the other cards stay hidden
 * information (CR 10.2.2a) which the Runner may not learn without a game
 * effect, rule or the Corp telling them (CR 10.2.2b). A choice opened while
 * a look choice resolves is part of the same look (CR 1.21.2, 1.21.6): the
 * choice Attitude Adjustment opens, here offering only "done" because HQ
 * holds no agenda, is the Corp's, made while it still looks at the other
 * cards, so the engine shows the Runner and a spectator one hidden option
 * for it, as for the look choice before it; it must not depend on the
 * looked-at cards, nor may the choice that follows, which offers to play
 * each looked-at operation left (or only to play no more when none is one).
 *
 * Each game is set up by legal moves (tests/helpers/game.ts). R&D is dealt
 * right after `newGame` with the same ids (`rd-card-1`, ...) in every game
 * of a comparison, which differ only in the definitions of the two cards
 * below the played operation.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, newGame } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectSameViews, step } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const AA = "rd-card-1";
/** The other two looked-at cards: no operation, one operation, two operations. */
const NONE = ["ice-wall", "enigma"] as const;
const ONE = ["beanstalk-royalties", "pad-campaign"] as const;
const TWO = ["beanstalk-royalties", "hedge-fund"] as const;

/**
 * Accelerated Diagnostics played from HQ with R&D, top first: Attitude
 * Adjustment, the two `others`, and two fillers that the draw takes.
 */
function played(others: readonly string[]): GameState {
  const s = newGame({ hq: ["accelerated-diagnostics"] });
  const rd = [
    ["attitude-adjustment", AA],
    ...others.map((d, i) => [d, `rd-card-${i + 2}`]),
    ["hedge-fund", "rd-below-1"],
    ["hedge-fund", "rd-below-2"],
  ].map(([def, id]) => putCard(s, def!, "corp:rd", { id: id! }).id);
  setZone(s, "corp:rd", rd);
  return step(s, {
    type: "play_operation",
    cardId: "accelerated-diagnostics-1",
  });
}

const choose = (s: GameState, optionId: string): GameState =>
  act(s, { type: "choose_option", optionId });

/** Attitude Adjustment played from among the looked-at cards: its own choice is open. */
const inChoice = (others: readonly string[]): GameState =>
  choose(played(others), `play-looked:${AA}`);

/** The choice about the rest of the looked-at cards is open. */
const afterChoice = (others: readonly string[]): GameState =>
  choose(inChoice(others), "done-agendas");

describe("Accelerated Diagnostics plays Attitude Adjustment, which opens a one-option choice (CR 1.21.2, 1.21.6, 10.2.2a, 10.2.3a)", () => {
  it("the Corp plays Attitude Adjustment and its choice is open with its one option, after it draws 2 cards and pays both costs", () => {
    const before = played(ONE);
    const credits = before.corp.credits;
    const s = choose(before, `play-looked:${AA}`);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe(AA);
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual(["done-agendas"]);
    // Attitude Adjustment costs 2 and its 2 cards are drawn from below the looked-at ones.
    expect(s.corp.credits).toBe(credits - 2);
    expect(s.corp.hand).toEqual(
      expect.arrayContaining(["rd-below-1", "rd-below-2"]),
    );
  });

  it("the Corp's answer finishes it: nothing is revealed or gained, and the Corp is asked about the rest of the looked-at cards", () => {
    const s = inChoice(ONE);
    const credits = s.corp.credits;
    const next = choose(s, "done-agendas");
    expect(next.corp.credits).toBe(credits);
    expect(next.pendingChoice?.sourceId).toBe("accelerated-diagnostics-1");
    expect(
      engineIdView(next, "corp").pendingChoice?.options.map((o) => o.id),
    ).toEqual(["play-looked:rd-card-2", "play-looked:none"]);
  });

  it("with no operation among the rest, only 'play no more' is offered, and playing none trashes both facedown", () => {
    const next = afterChoice(NONE);
    expect(next.pendingChoice?.options.map((o) => o.id)).toEqual([
      "play-looked:none",
    ]);
    const done = choose(next, "play-looked:none");
    expect(done.pendingChoice).toBeFalsy();
    for (const id of ["rd-card-2", "rd-card-3"]) {
      expect(done.cards[id]?.zone, id).toBe("corp:archives");
      expect(done.cards[id]?.faceup, id).toBe(false);
    }
  });

  it("while Attitude Adjustment's choice is open, the Runner and a spectator see the same game whatever the other looked-at cards are", () => {
    const none = inChoice(NONE);
    expectSameViews(none, inChoice(ONE), { label: "none against one" });
    expectSameViews(none, inChoice(TWO), { label: "none against two" });
    for (const viewer of ["runner", "spectator"] as const) {
      const choice = engineIdView(none, viewer).pendingChoice;
      expect(choice?.chooser, viewer).toBe("corp");
      expect(
        choice?.options.map((o) => o.label),
        viewer,
      ).toEqual(["Hidden"]);
    }
  });

  it("the Runner and a spectator see neither the other looked-at cards' titles nor their ids in that choice", () => {
    for (const viewer of ["runner", "spectator"] as const) {
      const shown = JSON.stringify(engineIdView(inChoice(ONE), viewer));
      expect(shown, viewer).not.toContain("Beanstalk Royalties");
      expect(shown, viewer).not.toContain("PAD Campaign");
      expect(shown, viewer).not.toContain("rd-card-2");
      expect(shown, viewer).not.toContain("rd-card-3");
    }
  });

  it("after the Corp answers it, the Runner and a spectator see the same game whatever the other looked-at cards are", () => {
    const none = afterChoice(NONE);
    expectSameViews(none, afterChoice(ONE), { label: "none against one" });
    expectSameViews(none, afterChoice(TWO), { label: "none against two" });
  });

  it("after the Corp plays no more, the Runner and a spectator see the same game whatever the other looked-at cards were", () => {
    const end = (others: readonly string[]) =>
      choose(afterChoice(others), "play-looked:none");
    expectSameViews(end(NONE), end(ONE), { label: "none against one" });
    expectSameViews(end(NONE), end(TWO), { label: "none against two" });
  });

  it("control: the Corp, who looked, may play the next looked-at operation after Attitude Adjustment, gaining its credits", () => {
    const next = afterChoice(ONE);
    const credits = next.corp.credits;
    const after = choose(next, "play-looked:rd-card-2");
    // Beanstalk Royalties: "Gain 3[credit]" (it costs 0).
    expect(after.corp.credits).toBe(credits + 3);
    expect(legalActions(after).length).toBeGreaterThan(0);
  });
});
