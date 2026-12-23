/**
 * Comprehensive Rules examples from chapter 2.
 * Each test plays that example's board.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { putCard, replaceIdentity } from "../helpers/setup.js";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  effectiveIceSubtypes,
  instantiateCard,
} from "../../src/index.js";
import { recomputeRunnerLink } from "../../src/state/hostingAndTrash/trashHooks.js";
import {
  addLingeringEffect,
  LINGERING_KIND_GRANTED_SUBTYPES,
} from "../../src/state/continuous/lingeringEffects.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("CR examples, chapter 2", () => {
  it("starts the Runner at the identity's printed base link (CR 2.9.1)", () => {
    const s = createInitialState();
    expect(s.runner.link).toBe(s.cards["runner-id"]?.link ?? 0);
    // Kate "Mac" McCaffrey prints 1 link and The Toolbox +2 link.
    const kate = instantiateCard(
      "kate-mac-mccaffrey-digital-tinker",
      "kate-id",
      "runner:identity",
    );
    kate.faceup = true;
    s.cards["kate-id"] = kate;
    replaceIdentity(s, "runner", "kate-id");
    putCard(s, "the-toolbox", "runner:installed", { id: "link-1" });
    expect([kate.link, s.cards["link-1"]?.link]).toEqual([1, 2]);
    recomputeRunnerLink(s);
    expect(s.runner.link).toBe(3);
  });

  it("keeps Lycan a sentry after Tinkering and one advancement (CR 2.16.5.ex1)", () => {
    const s = createInitialState();
    const lycan = instantiateCard("lycan", "lycan-1", "server:hq:ice");
    lycan.rezzed = true;
    lycan.advancementCounters = 1;
    s.cards["lycan-1"] = lycan;
    s.servers.hq.ice = ["lycan-1"];
    addLingeringEffect(s, {
      createdBy: "lycan-1",
      duration: { kind: "turn" },
      kind: LINGERING_KIND_GRANTED_SUBTYPES,
      payload: {
        cardId: "lycan-1",
        subtypes: ["sentry", "code gate", "barrier"],
      },
    });
    const subtypes = effectiveIceSubtypes(s, "lycan-1");
    expect(subtypes).toContain("sentry");
    expect(subtypes).toContain("code gate");
  });
});
