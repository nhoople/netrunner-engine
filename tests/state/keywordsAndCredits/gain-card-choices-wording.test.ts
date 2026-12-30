/**
 * Who is asked, and the words of every answer, for the choice
 * that Liquidation and Mutually Assured Destruction share: "trash any number
 * of your rezzed cards". The field check (docs/field-check.md) found that no
 * test read them.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The open question: who is asked, and each answer's words. */
function question(s: GameState) {
  return {
    chooser: s.pendingChoice?.chooser,
    labels: s.pendingChoice?.options.map((o) => o.label),
  };
}

const answer = (s: GameState, label: string): GameState =>
  act(s, {
    type: "choose_option",
    optionId: s.pendingChoice!.options.find((o) => o.label === label)!.id,
  });

describe("trash any number of your rezzed cards (CR 1.15.2, 9.12.2a)", () => {
  it.each([
    {
      card: "liquidation",
      reward: "+3¢",
    },
    {
      card: "mutually-assured-destruction",
      reward: "give 1 tag",
    },
  ])(
    "$card names each rezzed card and what trashing it brings, and drops one already chosen",
    ({ card, reward }) => {
      let s = newGame({
        hq: [card, "hokusai-grid", "crisium-grid", "ice-wall"],
      });
      // Set directly: how the Corp got its credits is not the subject.
      s.corp.credits = 20;
      s = rez(corpInstall(s, "hokusai-grid-1", "new"), "hokusai-grid-1");
      s = rez(corpInstall(s, "crisium-grid-1", "new"), "crisium-grid-1");
      // Not rezzed, so it is never named.
      s = corpInstall(s, "ice-wall-1", { ice: "hq" });
      s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
      s = play(s, `${card}-1`);
      expect(question(s)).toEqual({
        chooser: "corp",
        labels: [
          `Trash Hokusai Grid (${reward})`,
          `Trash Crisium Grid (${reward})`,
          "Done",
        ],
      });
      s = answer(s, `Trash Hokusai Grid (${reward})`);
      expect(question(s)).toEqual({
        chooser: "corp",
        labels: [`Trash Crisium Grid (${reward})`, "Done"],
      });
    },
  );
});
