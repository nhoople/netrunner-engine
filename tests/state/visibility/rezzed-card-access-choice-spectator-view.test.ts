/**
 * A rezzed (faceup) card accessed in a remote is open information, so a
 * spectator sees the choice its access opens and the access steps it is
 * at.
 *
 * CR 1.21.1: "Faceup cards are freely visible to all players." CR 10.2.3a:
 * open information is "any information about the game, game state, cards,
 * or abilities that is available to both players". A spectator sees open
 * information. CR 7.2.1 (appendix 11.6_1): "The card is accessed.
 * Conditions related to accessing this card are met." CR 7.2.2 (11.6_2):
 * "The Runner may use a single mid-access ability, such as the basic trash
 * ability."
 *
 * Printed text:
 * - Snare! (asset, rez cost 0): "When the Runner accesses this asset
 *   anywhere except in Archives, you may pay 4[credit]. If you do, give
 *   the Runner 1 tag and do 3 net damage."
 * - Ganked! (upgrade, rez cost 0): "When the Runner accesses this upgrade,
 *   you may trash it to choose a rezzed piece of ice protecting this
 *   server. The Runner encounters that ice."
 * - PAD Campaign (asset, trash cost 4): "When your turn begins, gain
 *   1[credit]." Nothing happens when it is accessed; the Runner may pay
 *   its trash cost with the basic trash ability, a mid-access ability.
 *
 * The engine offers the basic trash ability as a listed action during the
 * mid-access step, not as a pending choice, so the PAD Campaign test checks
 * that the spectator sees the faceup card and the real mid-access step;
 * the rezzed ambushes give a pending choice on a faceup accessed card.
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
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const X = "accessed-card";

/**
 * `defId` installed in a new remote and rezzed by the Corp after its
 * install action; the Runner runs the remote, walked passively until the
 * first choice opens or the Runner may finish the access.
 */
function accessRezzed(defId: string): GameState {
  // Cards in the grip, so Snare!'s 3 net damage would not flatline.
  let s = newGame({ grip: ["sure-gamble", "sure-gamble", "sure-gamble"] });
  // Set directly: enough for Snare!'s 4[credit] and PAD Campaign's rez
  // cost; how the Corp came by them is not what the test is about.
  s.corp.credits = 10;
  putCard(s, defId, "corp:hq", { id: X });
  s = corpInstall(s, X, "new");
  s = rez(s, X);
  const server = serverOf(s, X);
  s = toRunnerAction(s);
  s = act(s, { type: "basic_run", serverId: server });
  for (let i = 0; i < 40 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "finish_access")) return s;
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return passRun(s);
    s = act(s, next);
  }
  return s;
}

const choiceCount = (s: GameState) =>
  legalActions(s).filter((a) => a.type === "choose_option").length;

describe("A rezzed card accessed in a remote is open: the spectator sees the choice it opens (CR 1.21.1, 10.2.3a, 7.2.1)", () => {
  for (const [defId, title] of [
    ["snare", "Snare!"],
    ["ganked", "Ganked!"],
  ] as const) {
    it(`control: accessing a rezzed ${title} opens the Corp's "you may" choice, two options (${title})`, () => {
      const s = accessRezzed(defId);
      expect(s.run, "the run is still in progress").not.toBeNull();
      expect(choiceCount(s)).toBe(2);
    });

    it(`rezzed ${title}: the spectator's view holds the Corp's choice, with its two options, at the real step 11.6_1 (CR 10.2.3a, 7.2.1)`, () => {
      const s = accessRezzed(defId);
      const view = getPublicView(s, "spectator");
      expect(view.pendingChoice, "pending choice").not.toBeNull();
      expect(view.pendingChoice?.options).toHaveLength(2);
      expect(view.timingKey).toBe(s.timingKey);
      expect(view.timing.stepNumber).toBe("11.6_1");
      const root = view.servers.flatMap((x) => x.root);
      expect(root.map((c) => ({ title: c.title, rezzed: c.rezzed }))).toEqual([
        { title, rezzed: true },
      ]);
    });

    it(`rezzed ${title}: the spectator sees the same options, ids and labels, as the Runner (CR 10.2.3a)`, () => {
      const s = accessRezzed(defId);
      const options = (viewer: "runner" | "spectator") =>
        getPublicView(s, viewer).pendingChoice?.options.map((o) => ({
          id: o.id,
          label: o.label,
        }));
      expect(options("spectator")).toEqual(options("runner"));
    });
  }

  it("control: accessing a rezzed PAD Campaign, the Runner may use the basic trash ability (CR 7.2.2)", () => {
    const s = accessRezzed("pad-campaign");
    expect(legalActions(s).some((a) => a.type === "trash_accessed")).toBe(true);
  });

  it("rezzed PAD Campaign: the spectator sees the faceup card and the real mid-access step 11.6_2, where the Runner may pay its trash cost (CR 10.2.3a, 7.2.2)", () => {
    const s = accessRezzed("pad-campaign");
    const view = getPublicView(s, "spectator");
    expect(view.timingKey).toBe(s.timingKey);
    expect(view.timing.stepNumber).toBe("11.6_2");
    const root = view.servers.flatMap((x) => x.root);
    expect(root.map((c) => ({ title: c.title, rezzed: c.rezzed }))).toEqual([
      { title: "PAD Campaign", rezzed: true },
    ]);
  });
});
