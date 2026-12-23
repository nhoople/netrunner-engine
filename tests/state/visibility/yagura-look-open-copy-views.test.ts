/**
 * Yagura's first subroutine: the Corp looks at the top card of R&D and is
 * asked whether to add it to the bottom. A faceup copy of a card in
 * Archives must not tell the Runner or a spectator whether the looked-at
 * card has the same title. Expected values come from the rules and the
 * printed text only:
 *
 * - Yagura: "[subroutine] Look at the top card of R&D. You may add that
 *   card to the bottom of R&D. [subroutine] Do 1 net damage."
 * - Hedge Fund: "Gain 9[credit]." (played on turn 1, so a faceup copy is
 *   in Archives).
 * - CR 1.21.2: "When a player looks at a card, they are allowed to see the
 *   front face of the card even if the front face would not normally be
 *   visible to them. A player should look at that card without showing it
 *   to the other player if it is not normally visible to that player."
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D". CR
 *   10.2.2b: "A player cannot learn hidden information without the aid of
 *   a game effect, rule, or another player verbally communicating the
 *   information."
 * - CR 10.2.3a: open information includes "faceup cards in Archives".
 *
 * Form: games built by legal moves (tests/helpers/game.ts) that differ
 * only in the definition of the top card of R&D (the same id, `rd-top`):
 * Hedge Fund, the title of the faceup Archives copy, or PAD Campaign, a
 * card faceup nowhere. The Runner's and the spectator's views of the
 * Corp's open choice are compared, option ids and labels included.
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
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  newGame,
  play,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The top card of R&D in game A: the same title as the faceup Archives copy. */
const SAME = "hedge-fund";
/** The top card of R&D in game B: a card that is faceup nowhere. */
const OTHER = "pad-campaign";

/** One move as the match host takes it, with no driver answering what follows. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * The state where Yagura's first subroutine has the Corp's choice open.
 *
 * Corp turn 1: with `archivesCopy`, play Hedge Fund from HQ, so a faceup
 * copy goes to Archives; install Yagura protecting HQ (the first ice there
 * costs nothing). R&D is then exactly `top` (id `rd-top`) over an Ice Wall.
 * Runner turn 1: run HQ with the basic run action, the Corp rezzes Yagura
 * on approach (CR 6.9.2b), every other window is passed, the Runner breaks
 * nothing and its subroutines resolve until the Corp's choice opens.
 */
function yaguraLook(top: string, archivesCopy: boolean): GameState {
  let s = newGame({
    hq: archivesCopy ? ["yagura", "hedge-fund"] : ["yagura"],
  });
  setZone(s, "corp:rd", [
    putCard(s, top, "corp:rd", { id: "rd-top" }).id,
    putCard(s, "ice-wall", "corp:rd", { id: "rd-below" }).id,
  ]);
  if (archivesCopy) s = play(s, "hedge-fund-1");
  s = corpInstall(s, "yagura-1", { ice: "hq" });
  s = toRunnerAction(s);
  s = hostStep(s, { type: "basic_run", serverId: "hq" });
  for (let step = 0; step < 60 && s.run && !s.pendingChoice; step++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === "yagura-1") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    s = hostStep(s, next);
  }
  if (s.pendingChoice?.chooser !== "corp") {
    throw new Error(
      `setup: no Corp choice opened from Yagura (${s.timingKey}, chooser ${s.pendingChoice?.chooser ?? "none"})`,
    );
  }
  if (archivesCopy) {
    expect(
      engineIdView(s, "runner").opponent.discardPileFaceup,
      "setup: the played Hedge Fund is faceup in Archives for the Runner",
    ).toContain("hedge-fund-1");
  }
  return s;
}

/** The open choice as `viewer` sees it: chooser, option ids and labels. */
const choiceView = (s: GameState, viewer: Viewer) =>
  getPublicView(s, viewer).pendingChoice;

const VIEWERS = ["runner", "spectator"] as const satisfies Viewer[];

describe("Yagura: the Corp looks at the top card of R&D while a copy of a card is faceup in Archives (CR 1.21.2, 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  for (const viewer of VIEWERS) {
    it(`the ${viewer} sees the same open Corp choice, option ids and labels, whether the looked-at card is Hedge Fund (faceup in Archives) or a card faceup nowhere (CR 1.21.2, 10.2.2b)`, () => {
      const a = yaguraLook(SAME, true);
      const b = yaguraLook(OTHER, true);
      expect(choiceView(a, viewer)).toEqual(choiceView(b, viewer));
    });

    it(`control: with no copy faceup in Archives, the ${viewer} sees the same open Corp choice whether the looked-at card is Hedge Fund or PAD Campaign (CR 1.21.2, 10.2.2b)`, () => {
      const a = yaguraLook(SAME, false);
      const b = yaguraLook(OTHER, false);
      expect(choiceView(a, viewer)).toEqual(choiceView(b, viewer));
    });
  }

  it("control: the Corp, who looked, sees the looked-at card's title in an option label (CR 1.21.2)", () => {
    for (const [top, title] of [
      [SAME, "Hedge Fund"],
      [OTHER, "PAD Campaign"],
    ] as const) {
      const labels =
        engineIdView(yaguraLook(top, true), "corp").pendingChoice?.options.map(
          (o) => o.label,
        ) ?? [];
      expect(
        labels.some((label) => label.includes(title)),
        `an option label names ${title}: ${labels.join(" | ")}`,
      ).toBe(true);
    }
  });
});
