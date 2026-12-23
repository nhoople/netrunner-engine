/**
 * Analog Dreamers names a facedown card in a root to the Runner by where it
 * is, not by what it is.
 *
 * Analog Dreamers: "[click]: Run R&D. If successful, instead of breaching
 * R&D, you may choose 1 unrezzed non-ice card with no advancement counters
 * on it. The Corp shuffles that card into R&D."
 * CR 4.6.3: "Cards that are facedown are secret information and can only
 * be examined by the player who controls the card." CR 10.2.2a: facedown
 * cards in play are hidden information; CR 10.2.2b: the Runner cannot learn
 * them without a game effect or rule, and Analog Dreamers does not let the
 * Runner look at the card it may choose.
 *
 * Form: two games that differ only in which card the Corp installed
 * facedown in a remote (PAD Campaign or Adonis Campaign, given the same id
 * `root-card`), stepped the same way. The Runner (who chooses) and a
 * spectator get identical views at every stop up to and through the
 * choice; the Corp, who controls the card, sees which it is.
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
import {
  corpInstall,
  newGame,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ROOT_CARD = "root-card";
const DREAMERS = "analog-dreamers-1";
const VIEWERS: readonly Viewer[] = ["runner", "corp", "spectator"];

/** The Runner's action with Analog Dreamers installed and `defId` (as `root-card`) facedown in a remote. */
function build(defId: string): GameState {
  let s = newGame({ grip: ["analog-dreamers"] });
  putCard(s, defId, "corp:hq", { id: ROOT_CARD });
  s = corpInstall(s, ROOT_CARD, "new");
  s = toRunnerAction(s);
  s = runnerInstall(s, DREAMERS);
  return toRunnerAction(s);
}

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** Whether the open choice is Analog Dreamers' choice of a card. */
const dreamersChoiceOpen = (s: GameState) =>
  s.pendingChoice?.chooser === "runner" &&
  s.pendingChoice.options.some((o) => o.id.startsWith("ad-shuffle:"));

/**
 * Use Analog Dreamers and walk the run passively (every window passed, the
 * first listed option of any other Runner choice taken), recording each
 * viewer's view, to Analog Dreamers' choice. With `choose`, the Runner
 * then chooses `root-card` and the walk goes on to the run's end.
 */
function walk(
  s: GameState,
  choose: boolean,
): {
  views: Record<Viewer, PublicView[]>;
  atChoice: GameState;
  end: GameState;
} {
  const views = Object.fromEntries(
    VIEWERS.map((v): [Viewer, PublicView[]] => [v, []]),
  ) as Record<Viewer, PublicView[]>;
  const record = (x: GameState) => {
    for (const v of VIEWERS) views[v].push(getPublicView(x, v));
  };
  s = hostStep(s, {
    type: "use_paid_ability",
    cardId: DREAMERS,
    abilityId: "analog-dreamers-run",
  });
  record(s);
  let atChoice: GameState | undefined;
  for (let i = 0; i < 60; i++) {
    if (!s.run && s.timingKey === "runner.takeAction") break;
    const legal = legalActions(s);
    let next: Action | undefined;
    if (dreamersChoiceOpen(s)) {
      atChoice = s;
      if (!choose) break;
      next = { type: "choose_option", optionId: `ad-shuffle:${ROOT_CARD}` };
    } else {
      next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "choose_option") ??
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "pass_window");
    }
    if (!next) {
      throw new Error(
        `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = hostStep(s, next);
    record(s);
  }
  if (!atChoice) throw new Error("Analog Dreamers' choice did not open");
  return { views, atChoice, end: s };
}

describe("Analog Dreamers names an unrezzed card to the Runner only by where it is (CR 4.6.3, 10.2.2a)", () => {
  it("control: the Corp, who controls the card, sees which card is facedown in the remote; the Runner does not (CR 4.6.3)", () => {
    const rootTitles = (defId: string, viewer: Viewer) => {
      const s = build(defId);
      const server = serverOf(s, ROOT_CARD);
      return getPublicView(s, viewer)
        .servers.find((x) => x.id === server)
        ?.root.map((c) => c.title);
    };
    expect(rootTitles("pad-campaign", "corp")).toEqual(["PAD Campaign"]);
    expect(rootTitles("adonis-campaign", "corp")).toEqual(["Adonis Campaign"]);
    expect(rootTitles("pad-campaign", "runner")).toEqual([null]);
  });

  it("control: Analog Dreamers' choice offers the facedown card to the Runner, and choosing it shuffles it into R&D (Analog Dreamers)", () => {
    const { atChoice, end } = walk(build("pad-campaign"), true);
    const offered = engineIdView(atChoice, "runner").pendingChoice?.options.map(
      (o) => o.id,
    );
    expect(offered).toContain(`ad-shuffle:${ROOT_CARD}`);
    expect(end.cards[ROOT_CARD]?.zone).toBe("corp:rd");
  });

  for (const viewer of ["runner", "spectator"] as const) {
    it(`the ${viewer} sees the same Analog Dreamers run and choice whichever card is facedown in the remote (CR 4.6.3, 10.2.2b)`, () => {
      const pad = walk(build("pad-campaign"), false).views[viewer];
      const adonis = walk(build("adonis-campaign"), false).views[viewer];
      expect(pad.at(-1)?.pendingChoice?.chooser).toBe("runner");
      expect(pad).toEqual(adonis);
    });

    it(`the ${viewer} sees the same run to its end after the Runner chooses the facedown card, whichever card it is (CR 4.6.3, 10.2.2b)`, () => {
      const pad = walk(build("pad-campaign"), true).views[viewer];
      const adonis = walk(build("adonis-campaign"), true).views[viewer];
      expect(pad).toEqual(adonis);
    });
  }
});
