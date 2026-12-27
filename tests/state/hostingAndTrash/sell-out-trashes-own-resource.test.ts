/**
 * Sell Out: "As an additional cost to play this event, trash 1 of your
 * installed resources." The Runner carries that trash out (CR 1.14.5).
 */
import { beforeAll, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import { newGame, runnerInstall, toRunnerAction } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

it("Sell Out: the only installed resource is trashed by the Runner (CR 1.14.5, 1.16.10)", () => {
  let s = toRunnerAction(newGame({ grip: ["sell-out", "daily-casts"] }));
  s.runner.credits = 9;
  s = runnerInstall(s, "daily-casts-1");
  s = toRunnerAction(s);
  const r = applyAction(s, { type: "play_event", cardId: "sell-out-1" });
  if (!r.ok) throw new Error(r.error);
  expect(r.state.runner.discardPile).toContain("daily-casts-1");
  expect(
    r.events.filter((e) => e.kind === "trash_card" && e.card.startsWith("da")),
  ).toMatchObject([{ card: "daily-casts-1", by: "runner" }]);
});
