/**
 * What becomes pending when tags are avoided or removed, and whose removal
 * each card looks for (CR 10.5, 9.6.4b, 9.6.5c, 9.9.5).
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
  giveTags,
  hasPayableTagInterrupt,
  preventPendingTags,
  removeTags,
} from "../../../src/state/keywordsAndCredits/tags.js";
import { payCost } from "../../../src/state/keywordsAndCredits/costs.js";
import {
  corpInstall,
  endTurn,
  newGame,
  rez,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SOURCE = "net-analytics-1";
const SYNAPSE = "synapse-global-faster-than-thought";

/** The Runner's action phase with Net Analytics in a remote and `installed` in the rig. */
function board(
  installed: string[],
  opts: { corpIdentity?: string; rezzed?: boolean } = {},
): GameState {
  let s = newGame({
    hq: ["net-analytics"],
    ...(opts.corpIdentity ? { corpIdentity: opts.corpIdentity } : {}),
  });
  s = corpInstall(s, SOURCE, "new");
  if (opts.rezzed) s = rez(s, SOURCE);
  s = toRunnerAction(endTurn(s));
  for (const defId of installed) {
    putCard(s, defId, "runner:installed", { id: `${defId}-1` });
  }
  return s;
}

/** The abilities waiting for the next checkpoint that have a stored effect. */
const stored = (s: GameState) =>
  s.turn.storedConditionalPending.map((m) => ({
    cardId: m.cardId,
    abilityKey: m.abilityKey,
    controller: m.controller,
    mandatory: m.mandatory,
  }));

const VALENTINA = {
  cardId: "valentina-ferreira-carvalho-1",
  abilityKey: "on-remove-tags",
  controller: "runner",
  mandatory: true,
};
const THUNDER = {
  cardId: "thunder-art-gallery-1",
  abilityKey: "on-first-avoid-or-remove-tag",
  controller: "runner",
  mandatory: true,
};

describe("removing tags (CR 10.5.1, 1.14.5)", () => {
  it("the Runner's removal makes Valentina and Thunder Art Gallery pending, and no other card (CR 9.6.5)", () => {
    const s = board([
      "valentina-ferreira-carvalho",
      "thunder-art-gallery",
      "daily-casts",
    ]);
    giveTags(s, 1, SOURCE);
    removeTags(s, 1, "runner");
    expect(stored(s)).toEqual([VALENTINA, THUNDER]);
  });

  it("two removals before a checkpoint are two instances for Valentina, and one for Thunder Art Gallery (CR 9.6.4b, 9.6.5c)", () => {
    const s = board(["valentina-ferreira-carvalho", "thunder-art-gallery"]);
    giveTags(s, 2, SOURCE);
    removeTags(s, 1, "runner");
    removeTags(s, 1, "runner");
    expect(stored(s)).toEqual([VALENTINA, THUNDER, VALENTINA]);
  });

  it("the Corp's removal is not the Runner's: neither card reacts (CR 1.14.5)", () => {
    const s = board(["valentina-ferreira-carvalho", "thunder-art-gallery"]);
    giveTags(s, 1, SOURCE);
    expect(removeTags(s, 1, "corp")).toBe(1);
    expect(stored(s)).toEqual([]);
  });

  it("facedown, neither card has an ability (CR 8.1.4a)", () => {
    const s = board(["valentina-ferreira-carvalho", "thunder-art-gallery"]);
    s.cards[VALENTINA.cardId]!.faceup = false;
    s.cards[THUNDER.cardId]!.faceup = false;
    giveTags(s, 1, SOURCE);
    removeTags(s, 1, "runner");
    expect(stored(s)).toEqual([]);
  });

  it.each(["runner", "corp"] as const)(
    "Synapse Global: a tag removed by the %s is the first one, once a turn (CR 9.6.5c)",
    (by) => {
      const s = board([], { corpIdentity: SYNAPSE });
      giveTags(s, 2, SOURCE);
      removeTags(s, 1, by);
      removeTags(s, 1, by);
      expect(stored(s)).toEqual([
        {
          cardId: s.corp.identityId,
          abilityKey: "on-remove-tags",
          controller: "corp",
          mandatory: true,
        },
      ]);
    },
  );
});

describe("Net Analytics (CR 9.6.4b)", () => {
  const waiting = (s: GameState) => s.turn.inlineConditionalPending ?? [];

  it("rezzed, each removal is an instance that lets the Corp draw 1 card or decline", () => {
    const s = board([], { rezzed: true });
    giveTags(s, 2, SOURCE);
    removeTags(s, 1, "runner");
    removeTags(s, 1, "runner");
    expect(waiting(s)).toHaveLength(2);
    expect(waiting(s)[0]).toMatchObject({
      cardId: SOURCE,
      abilityKey: "may-draw-when-runner-avoids-or-removes-tags",
      controller: "corp",
      mandatory: true,
      effect: {
        op: "choose",
        chooser: "corp",
        options: [
          {
            id: "draw",
            label: "Draw 1 card",
            effect: { op: "do", action: { kind: "draw", side: "corp" } },
          },
          { id: "decline", label: "Decline" },
        ],
      },
    });
  });

  it("unrezzed, it has no ability (CR 9.1.7)", () => {
    const s = board([]);
    giveTags(s, 1, SOURCE);
    removeTags(s, 1, "runner");
    expect(waiting(s)).toEqual([]);
  });

  it("another rezzed card in a remote does nothing", () => {
    let s = newGame({ hq: ["pad-campaign"] });
    s = rez(corpInstall(s, "pad-campaign-1", "new"), "pad-campaign-1");
    s = toRunnerAction(endTurn(s));
    giveTags(s, 1, SOURCE);
    removeTags(s, 1, "runner");
    expect(waiting(s)).toEqual([]);
  });
});

describe("imminent tags (CR 9.9.4, 9.9.7a)", () => {
  /** 2 tags are imminent, and the Runner has Decoy to answer them with. */
  function imminent(installed = ["decoy", "thunder-art-gallery"]): GameState {
    const s = board(installed);
    giveTags(s, 2, SOURCE);
    expect(s.pendingTags?.remaining).toBe(2);
    return s;
  }

  it("preventing all of them avoids tags (CR 9.9.5)", () => {
    const s = imminent();
    expect(preventPendingTags(s, "all")).toBe(2);
    expect(stored(s)).toEqual([THUNDER]);
  });

  it.each([0, "all"] as const)(
    "with no tag left, or none prevented, nothing is avoided (CR 9.9.7a) (%s)",
    (amount) => {
      const s = imminent();
      if (amount === "all") s.pendingTags!.remaining = 0;
      expect(preventPendingTags(s, amount)).toBe(0);
      expect(stored(s)).toEqual([]);
    },
  );

  it("No One Home answers only if it was active when the window opened (CR 9.9.4c)", () => {
    const s = imminent(["no-one-home"]);
    expect(hasPayableTagInterrupt(s)).toBe(true);
    s.pendingTags!.activeAtOpen = [];
    expect(hasPayableTagInterrupt(s)).toBe(false);
  });

  it("a tag that is a cost cannot be prevented: no window opens for Decoy (CR 1.16.1b)", () => {
    const s = board(["decoy"]);
    payCost(s, "runner", { tags: 1 }, "test cost", s.cards["decoy-1"]);
    expect(s.pendingTags ?? null).toBeNull();
    expect(s.runner.tags).toBe(1);
  });
});
