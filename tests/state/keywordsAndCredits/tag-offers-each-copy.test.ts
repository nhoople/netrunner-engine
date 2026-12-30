/**
 * Cards that let the Corp give a tag when the Runner does something: each
 * copy has its own ability (CR 9.2.8d), "the first time each turn" counts
 * what happened before the card was active (CR 9.6.5c), and a cost the Corp
 * cannot pay is not offered (CR 1.16.1). Also Decoy after Jesminder Sareen
 * has already prevented the only tag (CR 9.9.7a).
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
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  rez,
  runToAccess,
  runnerInstall,
  serverOf,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PAD = "pad-campaign-1";
const OVERSEERS = ["overseer-matrix-1", "overseer-matrix-2"];
const OUTFIT = "the-outfit-family-owned-and-operated";
const RD = Array<string>(12).fill("hedge-fund");

const labels = (s: GameState) => s.pendingChoice?.options.map((o) => o.label);

describe("Overseer Matrix: each rezzed copy lets the Corp pay 1 credit for a tag when a card is trashed from its server (CR 9.2.8d, 1.16.1)", () => {
  /** The Runner trashes PAD Campaign beside `copies` rezzed copies. */
  function padTrashed(copies: number, corpCredits: number): GameState {
    let s = newGame({
      corpIdentity: OUTFIT, // does nothing here
      rd: RD,
      hq: ["pad-campaign", "overseer-matrix", "overseer-matrix"],
    });
    s.corp.credits = 20; // rezzing the upgrades is not the subject
    s = corpInstall(s, PAD, "new");
    const server = serverOf(s, PAD);
    for (const id of OVERSEERS.slice(0, copies)) {
      s = rez(corpInstall(s, id, { root: server }), id);
    }
    s = endTurn(s);
    s.corp.credits = corpCredits;
    s.runner.credits = 10; // to trash each card accessed
    s = runToAccess(toRunnerAction(s), server, PAD);
    return takeListed(s, { type: "trash_accessed", cardId: PAD }).state;
  }

  it("two copies: the Corp pays 1 credit for each and gives 2 tags (CR 9.2.8d)", () => {
    let s = padTrashed(2, 5);
    s = takeOffer(s, "Pay 1");
    expect(labels(s)).toEqual(["Pay 1¢ to give a tag", "Decline"]);
    expect(s.pendingChoice!.chooser).toBe("corp");
    s = takeOffer(s, "Pay 1");
    expect(s.runner.tags).toBe(2);
    expect(s.corp.credits).toBe(3);
  });

  it("two copies: the Corp may decline the first and pay for the second (CR 9.2.8d)", () => {
    const s = takeOffer(takeOffer(padTrashed(2, 5), "Decline"), "Pay 1");
    expect(s.runner.tags).toBe(1);
    expect(s.corp.credits).toBe(4);
  });

  it("two copies and 1 credit: once the Corp has paid for the first, they are not asked to pay for the second (CR 1.16.1)", () => {
    const s = takeOffer(padTrashed(2, 1), "Pay 1");
    expect(labels(s) ?? []).not.toContain("Pay 1¢ to give a tag");
    expect(s.runner.tags).toBe(1);
    expect(s.corp.credits).toBe(0);
  });

  it("two copies and 1 credit: the Corp who declines the first may still pay for the second (CR 1.16.1, 9.2.8d)", () => {
    const s = takeOffer(takeOffer(padTrashed(2, 1), "Decline"), "Pay 1");
    expect(s.runner.tags).toBe(1);
    expect(s.corp.credits).toBe(0);
  });

  it("a Corp with no credits is not asked to pay (CR 1.16.1)", () => {
    const s = padTrashed(1, 0);
    expect(labels(s) ?? []).not.toContain("Pay 1¢ to give a tag");
    expect(s.runner.tags).toBe(0);
  });

  it("control: a Corp with 1 credit is asked, and may spend it (CR 1.16.1)", () => {
    const asked = padTrashed(1, 1);
    expect(labels(asked)).toEqual(["Pay 1¢ to give a tag", "Decline"]);
    const s = takeOffer(asked, "Pay 1");
    expect(s.runner.tags).toBe(1);
    expect(s.corp.credits).toBe(0);
  });
});

describe("Better Citizen Program: the first run event or icebreaker each turn (CR 9.2.8d, 9.6.5c)", () => {
  const GIVE = "Give the Runner 1 tag";

  it("two scored copies: the Corp may give a tag with each (CR 9.2.8d)", () => {
    let s = newGame({
      corpIdentity: OUTFIT, // does nothing here
      rd: RD,
      hq: ["better-citizen-program", "better-citizen-program"],
      grip: ["corroder"],
    });
    s.corp.credits = 20; // to advance the agendas
    s = installAndScore(s, "better-citizen-program-1");
    s = installAndScore(toCorpAction(s), "better-citizen-program-2");
    s = runnerInstall(endTurn(s), "corroder-1");
    expect(labels(s)).toEqual([GIVE, "Decline"]);
    expect(s.pendingChoice!.options.map((o) => o.id)).toEqual([
      "decl:tag:better-citizen-program-1",
      "decl:decline",
    ]);
    s = takeOffer(s, GIVE);
    expect(labels(s)).toContain(GIVE);
    s = takeOffer(s, GIVE);
    expect(s.runner.tags).toBe(2);
  });

  it("an event that is not a run gives the Corp no offer (CR 9.6.5c)", () => {
    let s = newGame({
      corpIdentity: OUTFIT, // does nothing here
      rd: RD,
      hq: ["better-citizen-program"],
      grip: ["sure-gamble"],
    });
    s.corp.credits = 20; // to advance the agenda
    s = toRunnerAction(endTurn(installAndScore(s, "better-citizen-program-1")));
    s = step(s, { type: "play_event", cardId: "sure-gamble-1" });
    expect(labels(s) ?? []).not.toContain(GIVE);
    expect(s.runner.discardPile).toContain("sure-gamble-1");
  });

  it("Deep Red answers the install of Knight first, and the Corp may still give the tag (CR 9.2.8d)", () => {
    let s = newGame({
      corpIdentity: OUTFIT, // does nothing here
      rd: RD,
      hq: ["better-citizen-program"],
      grip: ["deep-red", "knight"],
    });
    s.corp.credits = 20; // to advance the agenda
    s = endTurn(installAndScore(s, "better-citizen-program-1"));
    s.runner.credits = 20; // nor is installing them the subject
    s = runnerInstall(runnerInstall(s, "deep-red-1"), "knight-1");
    if (s.pendingChoice?.chooser === "runner") s = takeOffer(s, "Decline");
    expect(labels(s)).toContain(GIVE);
    expect(takeOffer(s, GIVE).runner.tags).toBe(1);
  });

  it("a run event as the first event of the turn: the Corp may give the tag, and Comet still lets the Runner play another event (CR 9.2.8d)", () => {
    let s = newGame({
      corpIdentity: OUTFIT, // does nothing here
      rd: RD,
      hq: ["better-citizen-program"],
      grip: ["comet", "dirty-laundry", "sure-gamble"],
    });
    s.corp.credits = 20; // to advance the agenda
    s = endTurn(installAndScore(s, "better-citizen-program-1"));
    s.runner.credits = 20; // nor is paying for the cards the subject
    s = toRunnerAction(runnerInstall(s, "comet-1"));
    const play = legalActions(s).find(
      (a) => a.type === "play_event" && a.cardId === "dirty-laundry-1",
    );
    s = step(s, play!);
    expect(labels(s)).toContain(GIVE);
    s = takeOffer(s, GIVE);
    expect(s.runner.tags).toBe(1);
    // Comet's offer comes once the event has resolved, after its run.
    s = walk(s, (now) => !now.run, { answer: () => "breach" });
    expect(labels(s)).toEqual([
      "Play another event without spending a click",
      "Decline",
    ]);
  });

  it("control: the second icebreaker in a turn is not the first, so nothing is asked", () => {
    let s = newGame({
      corpIdentity: OUTFIT, // does nothing here
      rd: RD,
      hq: ["better-citizen-program"],
      grip: ["corroder", "corroder"],
    });
    s.corp.credits = 20; // to advance the agenda
    s = endTurn(installAndScore(s, "better-citizen-program-1"));
    s = takeOffer(runnerInstall(s, "corroder-1"), "Decline");
    s = runnerInstall(toRunnerAction(s), "corroder-2");
    expect(labels(s) ?? []).not.toContain(GIVE);
    expect(s.runner.tags).toBe(0);
  });
});

describe("Decoy may be used after Jesminder Sareen prevents the only tag (CR 9.9.7a)", () => {
  /** The Corp gives 1 tag with Ghost Branch, accessed in a run by Jesminder. */
  function oneTag(): GameState {
    let s = newGame({
      runnerIdentity: "jesminder-sareen-girl-behind-the-curtain",
      rd: RD,
      hq: ["ghost-branch"],
      grip: ["decoy", "reaver"],
      stack: Array<string>(5).fill("sure-gamble"),
    });
    const ghost = "ghost-branch-1";
    s = endTurn(advance(corpInstall(s, ghost, "new"), ghost));
    s.runner.credits = 10; // installing them is not the subject
    s = toRunnerAction(runnerInstall(runnerInstall(s, "decoy-1"), "reaver-1"));
    s = step(s, { type: "basic_run", serverId: serverOf(s, ghost) });
    return takeOffer(walk(s, (x) => !!x.pendingChoice));
  }
  const decoy = (s: GameState) =>
    legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "decoy-1",
    );

  it("the Runner trashes Decoy although no tag is left, and Reaver draws a card for it (CR 9.9.7a)", () => {
    let s = oneTag();
    expect(decoy(s)).toBeDefined();
    const cards = s.runner.hand.length;
    s = act(s, decoy(s)!);
    expect(s.cards["decoy-1"]!.zone).toBe("runner:heap");
    s = walk(s, (x) => x.runner.hand.length > cards || !x.run);
    expect(s.runner.hand).toHaveLength(cards + 1);
    expect(s.runner.tags).toBe(0);
  });

  it("control: the Runner who does nothing keeps Decoy and has 0 tags (CR 9.9.6a)", () => {
    let s = oneTag();
    const accept = legalActions(s).find((a) => a.type === "accept_tags");
    if (accept) s = act(s, accept);
    if (s.run) s = passRun(s);
    expect(s.runner.tags).toBe(0);
    expect(s.cards["decoy-1"]!.zone).toBe("runner:installed");
  });
});

describe("Crisis Management: 1 meat damage as the Corp's turn begins, if the Runner is tagged (CR 9.6.5b, 10.5.2)", () => {
  /** Crisis Management is scored; the Corp's next turn begins with `tags` tags and 3 cards in the grip. */
  function nextCorpTurn(tags: number): GameState {
    let s = newGame({
      corpIdentity: OUTFIT, // does nothing here
      rd: RD,
      hq: ["crisis-management"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 20; // to advance the agenda
    s = toRunnerAction(endTurn(installAndScore(s, "crisis-management-1")));
    s.runner.tags = tags;
    expect(s.runner.hand).toHaveLength(3);
    return toCorpAction(endTurn(s));
  }

  it("with 1 tag the Runner loses 1 card", () => {
    const s = nextCorpTurn(1);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(1);
  });

  it("control: with no tag the Runner loses nothing", () => {
    const s = nextCorpTurn(0);
    expect(s.runner.hand).toHaveLength(3);
    expect(s.runner.discardPile).toEqual([]);
  });
});
