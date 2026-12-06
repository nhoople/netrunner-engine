/**
 * Area 7, slice 7c: a card's own additional cost to rez, paid as an effect
 * (Valentão and Piranhas: "take 1 bad publicity or remove 1 tag").
 * - All the costs are paid together, at the price quoted before any is
 *   paid (CR 1.16.10b): removing a tag for Valentão does not raise its rez
 *   cost under Watchdog.
 * - A caller's own step after the rez waits until the rez is done, also
 *   when Valentão's choice of how to pay its cost is the one open
 *   (CR 8.1.2e).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { afterRezPaymentChoice, rezCard } from "../../../src/state/rez/rez.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

function choose(s: GameState, optionId: string): GameState {
  const r = applyAction(s, { type: "choose_option", optionId });
  if (!r.ok) throw new Error(`${s.timingKey}: ${r.error}`);
  return r.state;
}

/** Valentão facedown on HQ, the Runner with 2 tags, the Corp with 10. */
function board(): GameState {
  const s = createInitialState();
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  putCard(s, "valentao", "server:hq:ice", { id: "val-1" });
  s.runner.tags = 2;
  s.corp.credits = 10;
  return s;
}

describe("Valentão's own cost is paid with the rest, at one price (CR 1.16.10b)", () => {
  it("under Watchdog, removing a tag does not raise the rez cost quoted before", () => {
    const s = board();
    newRemote(s, "remote-1");
    const dog = putCard(s, "watchdog", "server:remote-1:root", { id: "wd-1" });
    dog.rezzed = true;
    dog.faceup = true;
    // The first ice rezzed this turn: 5, lowered by 1 per tag, is 3.
    expect(rezCard(s, "val-1", { costMode: "pay", sourceId: "val-1" }).ok).toBe(
      true,
    );
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "bad-pub",
      "remove-tag",
    ]);
    const t = choose(s, "remove-tag");
    expect(t.cards["val-1"]!.rezzed).toBe(true);
    expect(t.runner.tags).toBe(1);
    expect(t.corp.credits).toBe(10 - 3);
  });
});

describe("A step after the rez waits for Valentão's own cost (CR 8.1.2e)", () => {
  it("the caller's step runs once the Corp has paid and Valentão is rezzed", () => {
    const s = board();
    const runnerCredits = s.runner.credits;
    expect(rezCard(s, "val-1", { costMode: "pay", sourceId: "val-1" }).ok).toBe(
      true,
    );
    expect(s.cards["val-1"]!.rezzed).toBe(false);
    expect(
      afterRezPaymentChoice(s, "val-1", {
        op: "do",
        action: { kind: "gain_credits", side: "runner", amount: 1 },
      }),
    ).toBe(true);
    // Nothing yet: the Corp has not chosen how to pay.
    expect(s.runner.credits).toBe(runnerCredits);
    const t = choose(s, "bad-pub");
    expect(t.cards["val-1"]!.rezzed).toBe(true);
    expect(t.runner.credits).toBe(runnerCredits + 1);
  });
});
