/**
 * What tags set off at the edges of an instruction: cards that are trashed
 * while the Runner is tagged (CR 9.6.7), tags avoided or removed one at a
 * time (CR 9.9.4c, 10.5), and the cards whose words name who or when.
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
import { applyAction } from "../../../src/index.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import { markTrashWhenTagged } from "../../../src/state/keywordsAndCredits/taggedCondition.js";
import { giveTags } from "../../../src/state/keywordsAndCredits/tags.js";
import { computeRunnerMaxHandSize } from "../../../src/state/continuous/handSize.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const OUTFIT = "the-outfit-family-owned-and-operated";
const PAD = "pad-campaign-1";

/** The Runner's action phase with `installed` in the rig. */
function rig(
  installed: string[],
  opts: Parameters<typeof newGame>[0] = {},
): GameState {
  const s = toRunnerAction(endTurn(newGame(opts)));
  for (const defId of installed) {
    putCard(s, defId, "runner:installed", { id: `${defId}-1` });
  }
  return s;
}

describe("Rachel Beckman and Zona Sul Shipping: 'If you are tagged, trash this resource' (CR 9.6.7)", () => {
  const RACHEL = "rachel-beckman-1";
  const waiting = (s: GameState) =>
    s.pendingAbilities
      .filter((p) => p.abilityKey === "trash_self_when_tagged")
      .map((p) => ({
        sourceId: p.sourceId,
        controller: p.controller,
        mandatory: p.mandatory,
        status: p.status,
      }));
  const one = (sourceId: string) => ({
    sourceId,
    controller: "runner",
    mandatory: true,
    status: "pending",
  });

  it("a tagged Runner: each one's own ability becomes pending, once (CR 9.6.7a)", () => {
    const s = rig(["rachel-beckman", "daily-casts", "zona-sul-shipping"]);
    markTrashWhenTagged(s);
    expect(waiting(s)).toEqual([]); // not tagged
    s.runner.tags = 1;
    markTrashWhenTagged(s);
    expect(waiting(s)).toEqual([one(RACHEL), one("zona-sul-shipping-1")]);
  });

  it.each(["pending", "imminent", "resolving"] as const)(
    "no second instance while one is %s (CR 9.6.7b)",
    (status) => {
      const s = rig(["rachel-beckman"]);
      s.runner.tags = 1;
      markTrashWhenTagged(s);
      s.pendingAbilities[0]!.status = status;
      markTrashWhenTagged(s);
      expect(waiting(s)).toHaveLength(1);
    },
  );

  it("a resolved instance does not stop the next one (CR 9.6.7c)", () => {
    const s = rig(["rachel-beckman"]);
    s.runner.tags = 1;
    markTrashWhenTagged(s);
    s.pendingAbilities[0]!.status = "resolved";
    markTrashWhenTagged(s);
    expect(waiting(s).filter((p) => p.status === "pending")).toHaveLength(1);
  });

  it("another ability of the same card, pending, does not stop it (CR 9.6.7a)", () => {
    const s = rig(["rachel-beckman"]);
    s.runner.tags = 1;
    markTrashWhenTagged(s);
    s.pendingAbilities[0]!.abilityKey = "another ability";
    markTrashWhenTagged(s);
    expect(waiting(s)).toEqual([one(RACHEL)]);
  });

  it("Rachel Beckman is trashed as soon as the Runner lets a tag through that Decoy could have avoided (CR 10.3.5)", () => {
    let s = rig(["rachel-beckman", "decoy"]);
    giveTags(s, 1, "rachel-beckman-1");
    expect(s.pendingTags).toBeTruthy();
    s = step(s, { type: "accept_tags" });
    expect(s.runner.tags).toBe(1);
    expect(s.cards[RACHEL]!.zone).toBe("runner:heap");
  });
});

describe("Thunder Art Gallery answers the first of two tags avoided, before the second is decided (CR 9.9.4c)", () => {
  function twoTags(installed: string[]): GameState {
    const s = rig(installed, { grip: ["corroder"] });
    putCard(s, "decoy", "runner:installed", { id: "decoy-a" });
    putCard(s, "decoy", "runner:installed", { id: "decoy-b" });
    giveTags(s, 2, "decoy-a");
    return step(s, {
      type: "use_paid_ability",
      cardId: "decoy-a",
      abilityId: "decoy-prevent-tag",
    });
  }

  it("the install is offered while 1 tag is still to come", () => {
    const s = twoTags(["thunder-art-gallery"]);
    expect(s.pendingChoice?.sourceId).toBe("thunder-art-gallery-1");
    expect(s.pendingTags?.remaining).toBe(1);
    expect(s.runner.tags).toBe(0);
  });

  it("control: without it nothing is asked, and the second Decoy may still be used", () => {
    const s = twoTags([]);
    expect(s.pendingChoice).toBeNull();
    expect(s.pendingTags?.remaining).toBe(1);
    expect(legalActions(s)).toContainEqual(
      expect.objectContaining({ type: "use_paid_ability", cardId: "decoy-b" }),
    );
  });
});

describe("the basic action to remove a tag (CR 10.5.4)", () => {
  it("is refused, and says why, while the Runner is not tagged", () => {
    const r = applyAction(rig([]), { type: "basic_remove_tag" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toBe("The Runner is not tagged.");
  });
});

describe("Better Citizen Program gives the tag itself (CR 9.1.2)", () => {
  it("the tag Decoy may avoid comes from the agenda", () => {
    let s = newGame({
      corpIdentity: OUTFIT, // does nothing here
      rd: Array<string>(12).fill("hedge-fund"),
      hq: ["better-citizen-program"],
      grip: ["corroder"],
    });
    s.corp.credits = 20; // to advance the agenda
    s = toRunnerAction(endTurn(installAndScore(s, "better-citizen-program-1")));
    putCard(s, "decoy", "runner:installed", { id: "decoy-1" });
    s = takeOffer(runnerInstall(s, "corroder-1"), "Give the Runner 1 tag");
    expect(s.pendingTags?.sourceId).toBe("better-citizen-program-1");
  });
});

describe("Overseer Matrix: 'whenever the Runner trashes a card from this server' (CR 1.14.5)", () => {
  it.each([
    ["the Runner", "runner", 1],
    ["the Corp", "corp", 0],
  ] as const)("a card %s trashes", (_name, by, offers) => {
    let s = newGame({
      corpIdentity: OUTFIT, // does nothing here
      hq: ["pad-campaign", "overseer-matrix"],
    });
    s.corp.credits = 20; // rezzing is not the subject
    s = corpInstall(s, PAD, "new");
    s = corpInstall(s, "overseer-matrix-1", { root: serverOf(s, PAD) });
    s = rez(s, "overseer-matrix-1");
    trashCard(s, PAD, { by });
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    const asked =
      s.pendingChoice?.sourceId === "overseer-matrix-1" ||
      JSON.stringify([
        s.turn.storedConditionalPending,
        s.turn.inlineConditionalPending,
        s.turn.offersInTurn ?? [],
      ]).includes("overseer-matrix-1");
    expect(asked).toBe(offers === 1);
  });
});

describe("Safety First: 'draw 1 card if you do not have cards in your grip equal to or greater than your maximum hand size' (CR 8.4.5)", () => {
  it.each([
    ["1 card fewer than the maximum: 1 card is drawn", -1, 1],
    ["exactly the maximum: no card is drawn", 0, 0],
  ])("%s", (_name, off, drawn) => {
    let s = rig(["safety-first"], { stack: Array<string>(5).fill("diesel") });
    const size = computeRunnerMaxHandSize(s) + off;
    const grip = Array.from({ length: size }, (_, i) => `gamble-${i}`);
    for (const id of grip) putCard(s, "sure-gamble", "runner:grip", { id });
    setZone(s, "runner:grip", grip);
    s = toCorpAction(endTurn(s));
    expect(s.runner.hand).toHaveLength(size + drawn);
  });
});

describe("Bandwidth: 'If this run is successful, the Runner removes 1 tag' (CR 1.14.5a)", () => {
  function success(installed: string[]): GameState {
    let s = newGame({ hq: ["bandwidth"] });
    s = corpInstall(s, "bandwidth-1", { ice: "archives" });
    s = toRunnerAction(endTurn(s));
    for (const defId of installed) {
      putCard(s, defId, "runner:installed", { id: `${defId}-1` });
    }
    s.runner.credits = 5;
    s = startRun(s, "archives", "encounter_ice", 0, { rez: ["bandwidth-1"] });
    return walk(s, (x) => !x.run);
  }

  it("Valentina Ferreira Carvalho sees the Runner remove it, and gains 1 credit", () => {
    const s = success(["valentina-ferreira-carvalho"]);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.credits).toBe(6);
  });

  it("control: without her, no credit", () => {
    const s = success([]);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.credits).toBe(5);
  });
});

describe("servers with a successful run this turn (CR 6.9.5)", () => {
  it("a second success on the same server adds no second entry", () => {
    let s = rig([]);
    for (let i = 0; i < 2; i++) {
      s = act(s, { type: "basic_run", serverId: "archives" });
      s = walk(s, (x) => !x.run);
    }
    expect(s.turn.successfulRunServersThisTurn).toEqual(["archives"]);
  });
});
