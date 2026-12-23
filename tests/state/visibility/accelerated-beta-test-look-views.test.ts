/**
 * Accelerated Beta Test: the Corp looks at the top 3 cards of R&D, and the
 * Runner does not learn how many are ice until one is installed and rezzed
 * (faceup) or the rest are trashed (facedown). Expected values come from
 * the rules and the printed text only:
 *
 * - Accelerated Beta Test: "When you score Accelerated Beta Test, you may
 *   look at the top 3 cards of R&D. If any of those cards are ice, you may
 *   install and rez them, ignoring all costs. Trash the rest of the cards
 *   you looked at."
 * - CR 1.21.2: "A player should look at that card without showing it to the
 *   other player if it is not normally visible to that player."
 * - CR 1.21.1: "Faceup cards are freely visible to all players." A rezzed
 *   Corp card is faceup.
 * - CR 4.4.6b: "If a Corp card is not visible to the Runner when it is
 *   trashed or discarded, then it is put in Archives facedown." CR 4.4.6c:
 *   "The facedown cards in Archives are visible only to the Corp."
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D". CR
 *   10.2.2b: "A player cannot learn hidden information without the aid of a
 *   game effect, rule, or another player verbally communicating the
 *   information." CR 10.2.3a: a spectator sees open information only.
 *
 * Form: games that differ only in the definitions of the three cards the
 * Corp looks at (ids `seen-0` to `seen-2`): 0, 1 or 3 of them ice. Each is
 * stepped the same way with `applyAction`, and the Runner's and the
 * spectator's views are compared at every stop.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { installAndScore, newGame } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SEEN = ["seen-0", "seen-1", "seen-2"] as const;
const NO_ICE = ["hedge-fund", "pad-campaign", "hostile-takeover"] as const;
const ONE_ICE = ["ice-wall", "pad-campaign", "hostile-takeover"] as const;
const THREE_ICE = ["ice-wall", "enigma", "ice-wall"] as const;

const VIEWERS: readonly Viewer[] = ["runner", "spectator"];

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * The Corp installs Accelerated Beta Test in a new remote, advances it over
 * turns 1 and 2 and scores it. `top` are the three cards under R&D's top
 * card (that one is drawn on turn 2). Returns the state the score leaves.
 */
function scoreIt(top: readonly string[]): GameState {
  const s = newGame({ hq: ["accelerated-beta-test"] });
  putCard(s, "hedge-fund", "corp:rd", { id: "rd-draw", index: 0 });
  top.forEach((defId, i) => {
    putCard(s, defId, "corp:rd", { id: SEEN[i], index: i + 1 });
  });
  return installAndScore(s, "accelerated-beta-test-1");
}

function choose(s: GameState, test: (id: string) => boolean): GameState {
  const a = legalActions(s).find(
    (x) => x.type === "choose_option" && test(x.optionId),
  );
  if (!a) {
    throw new Error(
      `no such option at ${s.timingKey}: ${(s.pendingChoice?.options ?? [])
        .map((o) => `${o.id} (${o.label})`)
        .join(", ")}`,
    );
  }
  return hostStep(s, a);
}

/** The Corp chooses to look (the listed option named "look"). */
const lookAt = (s: GameState) => choose(s, (id) => id.includes("look"));

/**
 * After the look, the Corp installs none of the cards: at each of its
 * choices it takes the option that does not install. Returns each stop's
 * state, the last one with the ability resolved.
 */
function installNone(s: GameState): GameState[] {
  const stops = [s];
  for (let i = 0; i < 10 && s.pendingChoice; i++) {
    s = choose(s, (id) => id.includes("skip"));
    stops.push(s);
  }
  if (s.pendingChoice) throw new Error("the Corp's choices did not end");
  return stops;
}

function viewsAt(stops: readonly GameState[], viewer: Viewer): PublicView[] {
  return stops.map((s) => getPublicView(s, viewer));
}

describe("Accelerated Beta Test: while the Corp decides, the Runner and a spectator do not learn how many of the 3 looked-at cards are ice (CR 1.21.2, 10.2.2b)", () => {
  it("at the offer to look, the Runner's and the spectator's views are the same with 0, 1 or 3 ice on top of R&D (CR 10.2.2a)", () => {
    const [a, b, c] = [NO_ICE, ONE_ICE, THREE_ICE].map(scoreIt) as [
      GameState,
      GameState,
      GameState,
    ];
    expect(a.pendingChoice?.chooser).toBe("corp");
    for (const s of [b, c]) {
      expect(s.timingKey).toBe(a.timingKey);
      for (const viewer of VIEWERS) {
        expect(getPublicView(s, viewer), viewer).toEqual(
          getPublicView(a, viewer),
        );
      }
    }
  });

  it("at every stop while the Corp looks and installs none, the Runner's and the spectator's views are the same with 0, 1 or 3 ice (CR 1.21.2, 10.2.2b)", () => {
    const [a, b, c] = [NO_ICE, ONE_ICE, THREE_ICE].map((top) =>
      installNone(lookAt(scoreIt(top))),
    ) as [GameState[], GameState[], GameState[]];
    for (const stops of [b, c]) {
      expect(stops.map((s) => s.timingKey)).toEqual(a.map((s) => s.timingKey));
      for (const viewer of VIEWERS) {
        expect(viewsAt(stops, viewer), viewer).toEqual(viewsAt(a, viewer));
      }
    }
  });

  it("control: the Corp, who looks, sees the cards, so its views of the games differ after the look (CR 1.21.2)", () => {
    const a = lookAt(scoreIt(NO_ICE));
    const c = lookAt(scoreIt(THREE_ICE));
    expect(c.timingKey).toBe(a.timingKey);
    expect(getPublicView(c, "corp")).not.toEqual(getPublicView(a, "corp"));
  });

  it("the cards the Corp does not install are trashed facedown: Archives holds them for the Corp, not faceup for the Runner (CR 4.4.6b, 4.4.6c)", () => {
    for (const top of [NO_ICE, THREE_ICE]) {
      const stops = installNone(lookAt(scoreIt(top)));
      const end = stops.at(-1)!;
      expect(engineIdView(end, "corp").self.discardPile).toEqual(
        expect.arrayContaining([...SEEN]),
      );
      const runner = engineIdView(end, "runner");
      for (const id of SEEN) {
        expect(runner.opponent.discardPileFaceup).not.toContain(id);
      }
      expect(runner.opponent.deckCount).toBe(
        engineIdView(stops[0]!, "runner").opponent.deckCount - 3,
      );
    }
  });

  it("an ice the Corp installs and rezzes is faceup to the Runner, and the rest are trashed facedown: the Runner's view is the same whatever the 2 trashed cards were (CR 1.21.1, 4.4.6b)", () => {
    const installFirst = (top: readonly string[]) => {
      let s = lookAt(scoreIt(top));
      s = choose(s, (id) => id.includes("install") && id.includes("seen-0"));
      // Where to install: a new remote server.
      s = choose(s, (id) => id.includes("new_remote"));
      for (let i = 0; i < 10 && s.pendingChoice; i++) {
        s = choose(s, (id) => id.includes("skip"));
      }
      return s;
    };
    const a = installFirst(ONE_ICE);
    const b = installFirst(["ice-wall", "hedge-fund", "prisec"]);
    for (const end of [a, b]) {
      const runner = engineIdView(end, "runner");
      const ice = runner.servers.flatMap((x) => x.ice);
      expect(ice).toContainEqual(
        expect.objectContaining({
          id: "seen-0",
          title: "Ice Wall",
          rezzed: true,
        }),
      );
      expect(runner.opponent.discardPileFaceup).not.toContain("seen-1");
      expect(runner.opponent.discardPileFaceup).not.toContain("seen-2");
      expect(engineIdView(end, "corp").self.discardPile).toEqual(
        expect.arrayContaining(["seen-1", "seen-2"]),
      );
    }
    expect(b.timingKey).toBe(a.timingKey);
    for (const viewer of VIEWERS) {
      expect(getPublicView(b, viewer), viewer).toEqual(
        getPublicView(a, viewer),
      );
    }
  });
});
