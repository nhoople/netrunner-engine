/**
 * Raman Rai asks the Corp after each draw, once per turn, whether or not
 * Archives holds a card to swap with. Expected values come from the rules
 * and the printed text only:
 *
 * - Raman Rai (asset): "Once per turn → When you draw a card, you may lose
 *   [click]. If you do, reveal that card and 1 card in Archives of the same
 *   type. Swap those cards."
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored." With no
 *   Archives card of the drawn card's type, the Corp may still lose [click]
 *   and reveal the drawn card; only the swap is ignored.
 * - CR 9.6.9: an ability with "may" is an optional conditional ability;
 *   CR 9.6.9a: "Players are not required to trigger optional conditional
 *   abilities." CR 9.6.9d: "A conditional ability and its source are
 *   considered used when any optional component of the ability's effects
 *   is carried out." So declining does not use the once-per-turn ability,
 *   and losing [click] does.
 * - CR 8.4.2: a drawn card is set aside, and "When resolving any such
 *   abilities is complete, the set-aside cards are added to their owner's
 *   hand." So where the drawn card ends up is checked once play reaches
 *   the Corp's first action.
 * - CR 10.2.2a: facedown cards in Archives and cards in HQ or R&D are
 *   hidden information. Whether the Corp is asked must not tell the Runner
 *   what Archives holds or what was drawn.
 *
 * Form: each game is set up by legal moves (tests/helpers/game.ts). On
 * turn 1 the Corp installs and rezzes Raman Rai and plays Beanstalk
 * Royalties (an operation, so it goes to Archives faceup). Its mandatory
 * draw on turn 2 draws the card dealt second from the top of R&D (the
 * first is drawn on turn 1). Each option of the question is tried, and an
 * option that loses [click] is told apart from one that does not by the
 * Corp's clicks, not by its label or id.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { atCorpAction, drive, must } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const RAMAN = "raman-rai-1";

/**
 * From the Runner's action, the Runner takes a credit with each click and
 * play goes on, passing each window, to the first choice of the Corp's
 * turn (or its first action if none opens).
 */
function runnerPassesToCorpTurn(s: GameState): GameState {
  while (s.activeSide === "runner" && s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  return drive(s, atCorpAction);
}

/**
 * Raman Rai installed and rezzed, and one Beanstalk Royalties per entry of
 * `archives` played (to Archives) on turn 1; the Corp's mandatory draw on
 * turn 2 draws `drawn`. Returns the game at the first choice after that
 * draw.
 */
function atDraw(drawn: string, archives: 1 | 2 = 1): GameState {
  const ops = Array.from({ length: archives }, () => "beanstalk-royalties");
  let s = newGame({
    hq: ["raman-rai", ...ops],
    rd: ["pad-campaign", drawn, "enigma"],
  });
  s = corpInstall(s, RAMAN, "new");
  s = rez(s, RAMAN);
  for (let i = 1; i <= archives; i++) s = play(s, `beanstalk-royalties-${i}`);
  s = endTurn(s);
  return runnerPassesToCorpTurn(s);
}

/**
 * Every state reached by answering `source`'s choice, one per path
 * through its options (follow-up choices from the same card included).
 */
function answers(s: GameState, source: string): GameState[] {
  if (s.pendingChoice?.sourceId !== source) return [s];
  return legalActions(s)
    .filter((a) => a.type === "choose_option")
    .flatMap((a) => answers(must(s, a), source));
}

/** The reveals `viewer` sees in `s` that it did not see in `from`. */
function newReveals(from: GameState, s: GameState, viewer: Viewer) {
  const seen = new Set(getPublicView(from, viewer).reveals.map((r) => r.seq));
  return getPublicView(s, viewer)
    .reveals.filter((r) => !seen.has(r.seq))
    .flatMap((r) => r.cards);
}

const ICE_WALL = { defId: "ice-wall", title: "Ice Wall" };
const HEDGE_FUND = { defId: "hedge-fund", title: "Hedge Fund" };

describe("Raman Rai with no Archives card of the drawn card's type (CR 1.2.4, 9.6.9)", () => {
  it("control: Archives holds Beanstalk Royalties faceup and no ice, and the Corp drew Ice Wall", () => {
    const s = atDraw("ice-wall");
    expect(s.corp.deck, "Ice Wall drawn").not.toContain("ice-wall-1");
    expect(s.corp.discardPile).toEqual(["beanstalk-royalties-1"]);
    expect(s.cards["beanstalk-royalties-1"]?.faceup).toBe(true);
  });

  it("the Corp is still asked after drawing Ice Wall (CR 1.2.4)", () => {
    const s = atDraw("ice-wall");
    expect(s.pendingChoice?.sourceId, "Raman Rai's question").toBe(RAMAN);
    expect(s.pendingChoice?.chooser).toBe("corp");
  });

  it("each answer either changes nothing or loses [click] and reveals Ice Wall, which ends in HQ while Archives is unchanged; both answers are offered (CR 1.2.4, 9.6.9a)", () => {
    const s = atDraw("ice-wall");
    const clicks = s.corp.clicks;
    const leaves = answers(s, RAMAN);
    const lost = leaves.filter((x) => x.corp.clicks === clicks - 1);
    const declined = leaves.filter((x) => x.corp.clicks === clicks);
    expect(lost.length, "an answer that loses [click]").toBeGreaterThan(0);
    expect(declined.length, "an answer that declines").toBeGreaterThan(0);
    expect(lost.length + declined.length, "no answer loses 2 clicks").toBe(
      leaves.length,
    );
    for (const end of leaves.map(toCorpAction)) {
      expect(end.cards["ice-wall-1"]?.zone, "Ice Wall ends in HQ").toBe(
        "corp:hq",
      );
      expect(end.corp.hand, "HQ: the drawn card added").toEqual([
        ...s.corp.hand,
        "ice-wall-1",
      ]);
      expect(end.corp.discardPile, "Archives unchanged").toEqual(
        s.corp.discardPile,
      );
    }
    for (const end of lost) {
      for (const viewer of ["runner", "spectator"] as const) {
        expect(
          newReveals(s, end, viewer),
          `${viewer} sees Ice Wall revealed`,
        ).toContainEqual(ICE_WALL);
      }
    }
    for (const end of declined) {
      expect(
        newReveals(s, end, "runner"),
        "nothing revealed on a decline",
      ).not.toContainEqual(ICE_WALL);
    }
  });

  it("the Runner's view of the question is the same whether or not Archives holds a card of the drawn card's type (CR 10.2.2a)", () => {
    const none = atDraw("ice-wall");
    const one = atDraw("hedge-fund");
    expect(one.pendingChoice?.sourceId, "control: asked with a match").toBe(
      RAMAN,
    );
    expect(getPublicView(none, "runner").pendingChoice).toEqual(
      getPublicView(one, "runner").pendingChoice,
    );
  });
});

describe("Raman Rai is used once per turn (CR 9.6.9d)", () => {
  /** The answer to the turn-2 question with `clicksLost` clicks lost, played on to the Corp's first action. */
  function answered(clicksLost: 0 | 1): GameState {
    const s = atDraw("ice-wall");
    const end = answers(s, RAMAN).find(
      (x) => x.corp.clicks === s.corp.clicks - clicksLost,
    );
    if (!end) throw new Error(`no answer loses ${clicksLost} clicks`);
    return toCorpAction(end);
  }

  it("after the Corp loses [click] to it, a second draw the same turn does not ask again", () => {
    const s = answered(1);
    const hand = s.corp.hand.length;
    const after = act(s, { type: "basic_draw" });
    expect(after.corp.hand.length, "Enigma drawn").toBe(hand + 1);
    expect(after.corp.hand).toContain("enigma-1");
    expect(after.pendingChoice?.sourceId, "no second question").not.toBe(RAMAN);
    expect(
      legalActions(after).some((a) => a.type === "choose_option"),
      "no choice open",
    ).toBe(false);
  });

  it("control: after the Corp declines it, a second draw the same turn asks again", () => {
    const s = answered(0);
    const after = act(s, { type: "basic_draw" });
    expect(after.corp.deck, "Enigma drawn").not.toContain("enigma-1");
    expect(after.pendingChoice?.sourceId, "asked again").toBe(RAMAN);
  });
});

describe("Raman Rai with an Archives card of the drawn card's type (CR 9.6.9)", () => {
  it("every answer that loses [click] swaps the drawn Hedge Fund with a Beanstalk Royalties from Archives; none only reveals", () => {
    const s = atDraw("hedge-fund", 2);
    expect(s.pendingChoice?.sourceId, "Raman Rai's question").toBe(RAMAN);
    const archived = ["beanstalk-royalties-1", "beanstalk-royalties-2"];
    expect([...s.corp.discardPile].sort(), "control: Archives").toEqual(
      archived,
    );
    const clicks = s.corp.clicks;
    const leaves = answers(s, RAMAN);
    const lost = leaves.filter((x) => x.corp.clicks === clicks - 1);
    expect(lost.length, "an answer that loses [click]").toBeGreaterThan(0);
    for (const end of lost.map(toCorpAction)) {
      expect(end.cards["hedge-fund-1"]?.zone, "Hedge Fund to Archives").toBe(
        "corp:archives",
      );
      const toHq = archived.filter((id) => end.corp.hand.includes(id));
      expect(toHq.length, "one Beanstalk Royalties to HQ").toBe(1);
      expect(end.corp.hand, "HQ: the swapped-in card added").toEqual([
        ...s.corp.hand,
        toHq[0],
      ]);
      const shown = newReveals(s, end, "runner");
      expect(shown, "Hedge Fund revealed").toContainEqual(HEDGE_FUND);
      expect(shown, "Beanstalk Royalties revealed").toContainEqual({
        defId: "beanstalk-royalties",
        title: "Beanstalk Royalties",
      });
    }
  });

  it("the Corp may decline: an answer leaves its clicks and Archives unchanged, reveals nothing, and Hedge Fund ends in HQ (CR 9.6.9a)", () => {
    const s = atDraw("hedge-fund", 2);
    const declined = answers(s, RAMAN).filter(
      (x) => x.corp.clicks === s.corp.clicks,
    );
    expect(declined.length, "a declining answer").toBeGreaterThan(0);
    for (const end of declined.map(toCorpAction)) {
      expect(end.corp.hand, "HQ: Hedge Fund added").toEqual([
        ...s.corp.hand,
        "hedge-fund-1",
      ]);
      expect(end.corp.discardPile).toEqual(s.corp.discardPile);
      expect(newReveals(s, end, "runner")).not.toContainEqual(HEDGE_FUND);
    }
  });
});

describe("Raman Rai: only a rezzed copy asks (CR 9.6.5b)", () => {
  it.each([1, 2] as const)(
    "with two Raman Rai installed and only copy %i rezzed, that copy asks once and the other never does",
    (rezzed) => {
      let s = newGame({
        hq: ["raman-rai", "raman-rai"],
        rd: ["pad-campaign", "ice-wall"],
      });
      s = corpInstall(s, "raman-rai-1", "new");
      s = corpInstall(s, "raman-rai-2", "new");
      s = rez(s, `raman-rai-${rezzed}`);
      s = runnerPassesToCorpTurn(endTurn(s));
      expect(s.cards[`raman-rai-${3 - rezzed}`]?.rezzed, "control").toBe(false);
      expect(s.pendingChoice?.sourceId, "the question's source").toBe(
        `raman-rai-${rezzed}`,
      );
      for (const end of answers(s, `raman-rai-${rezzed}`)) {
        expect(end.pendingChoice, "no second question").toBeNull();
        expect(toCorpAction(end).corp.hand).toContain("ice-wall-1");
      }
    },
  );
});
